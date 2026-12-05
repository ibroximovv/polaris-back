import { createHash, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { PaymeTransactionState } from '@nestjs-template/types';
import type { PaymeTransaction, Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { PAYME_CONFIG, type PaymeConfig } from './payme.config';
import {
  PAYME_LOGIN,
  PAYME_PROVIDER,
  PAYME_STATE_CODES,
  PAYME_TIMEOUT_CANCEL_REASON,
  type PaymeMethod,
  isPaymeTransactionExpired,
  toSom,
  toTiyin,
} from './payme.constants';
import { PaymeError } from './payme.error';
import { buildCourseReceipt, receiptTotal } from './payme.receipt';
import type { PaymeAccount, PaymeRequest, PaymeStatementTransaction } from './payme.types';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const orderSelect = {
  id: true,
  user_id: true,
  course_id: true,
  amount: true,
  status: true,
  course: { select: { title: true } },
} as const;
type PayableOrder = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;

/**
 * Payme Merchant API (JSON-RPC). Payme's server calls us:
 *
 *   1. the student gets a checkout link (`POST /payments/checkout`) and pays on Payme's page;
 *   2. Payme calls `POST /payments/payme`: CheckPerformTransaction -> CreateTransaction ->
 *      PerformTransaction (the order becomes PAID and the course opens), later possibly
 *      CancelTransaction (refund), CheckTransaction and GetStatement (reconciliation).
 *
 * Every method is idempotent: Payme repeats a request after a network error and must get the
 * same answer again.
 */
@Injectable()
export class PaymeService implements OnModuleInit {
  private readonly logger = new Logger(PaymeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    @Inject(PAYME_CONFIG) private readonly config: PaymeConfig,
  ) {}

  onModuleInit(): void {
    const missing = [
      ['PAYME_MERCHANT_ID', this.config.merchantId],
      ['PAYME_KEY', this.config.key],
    ].filter(([, value]) => !value);
    if (missing.length > 0) {
      this.logger.warn(`Payme is not configured (${missing.map(([key]) => key).join(', ')}); payments will not work`);
    }
    if (this.config.checkoutUrl.includes('test.paycom.uz')) {
      this.logger.warn('Payme sandbox checkout (test.paycom.uz) is in use: no real money is charged');
    }
  }

  // ---------------------------------------------------------------------------
  // Authorization
  // ---------------------------------------------------------------------------

  /** Checks `Authorization: Basic base64("Paycom:<key>")` in constant time. */
  authorize(header: string | undefined): void {
    const expectedKey = this.config.key;
    if (!expectedKey) {
      this.logger.error('PAYME_KEY is not set: every Payme request is refused');
      throw PaymeError.insufficientPrivileges();
    }
    if (!header?.startsWith('Basic ')) throw PaymeError.insufficientPrivileges();

    const decoded = Buffer.from(header.slice(6).trim(), 'base64').toString('utf-8');
    // The key itself may contain ':' — split on the first one only.
    const separator = decoded.indexOf(':');
    if (separator < 0) throw PaymeError.insufficientPrivileges();

    const login = decoded.slice(0, separator);
    const key = decoded.slice(separator + 1);
    if (login !== PAYME_LOGIN || !safeEqual(key, expectedKey)) {
      this.logger.warn('Payme request refused: wrong login or key');
      throw PaymeError.insufficientPrivileges();
    }
  }

  // ---------------------------------------------------------------------------
  // Dispatcher
  // ---------------------------------------------------------------------------

  async handle(request: PaymeRequest): Promise<unknown> {
    const params = request.params ?? {};
    switch (request.method as PaymeMethod) {
      case 'CheckPerformTransaction':
        return this.checkPerformTransaction(params.account, params.amount);
      case 'CreateTransaction':
        return this.createTransaction(params.id, params.time, params.amount, params.account);
      case 'PerformTransaction':
        return this.performTransaction(params.id);
      case 'CancelTransaction':
        return this.cancelTransaction(params.id, params.reason);
      case 'CheckTransaction':
        return this.checkTransaction(params.id);
      case 'GetStatement':
        return this.getStatement(params.from, params.to);
      default:
        throw PaymeError.methodNotFound(request.method);
    }
  }

  // ---------------------------------------------------------------------------
  // Methods
  // ---------------------------------------------------------------------------

  /** Can the order be paid? With a configured IKPU the fiscal receipt (`detail`) is returned too. */
  async checkPerformTransaction(account: PaymeAccount | undefined, amount: unknown): Promise<unknown> {
    const order = await this.resolveOrder(account);
    await this.assertPayable(order);
    const amountInTiyin = this.assertAmountMatches(order, amount);

    const fiscal = this.config.fiscal;
    if (!fiscal) return { allow: true };

    const detail = buildCourseReceipt(order.course.title, amountInTiyin, fiscal);
    // Payme rejects a receipt whose total differs from the amount; catch it before money moves.
    if (receiptTotal(detail) !== amountInTiyin) throw PaymeError.invalidAmount();
    return { allow: true, detail };
  }

  /** Creates the transaction, or returns the existing one for a repeated request. */
  async createTransaction(
    transactionId: unknown,
    time: unknown,
    amount: unknown,
    account: PaymeAccount | undefined,
  ): Promise<unknown> {
    if (typeof transactionId !== 'string' || transactionId === '') throw PaymeError.invalidRequest('id');
    if (typeof time !== 'number') throw PaymeError.invalidRequest('time');

    const existing = await this.findTransaction(transactionId);
    if (existing) return this.repeatCreate(existing);

    const order = await this.resolveOrder(account);
    await this.assertPayable(order);
    const amountInTiyin = this.assertAmountMatches(order, amount);
    if (isPaymeTransactionExpired(time)) throw PaymeError.cannotPerform('transaction timed out');

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        // Row lock: two parallel CreateTransaction calls for one order must not both pass.
        await tx.$queryRaw`SELECT id FROM orders WHERE id = ${order.id}::uuid FOR UPDATE`;
        await this.releaseOrRejectActive(tx, order.id);
        return tx.paymeTransaction.create({
          data: {
            transaction_id: transactionId,
            order_id: order.id,
            amount: toSom(amountInTiyin),
            state: 'CREATED',
            time: BigInt(time),
            create_time: BigInt(Date.now()),
          },
        });
      });
      return this.createdView(created);
    } catch (error) {
      // The same Payme id raced with itself: answer like a repeated request.
      if ((error as { code?: unknown } | null)?.code === 'P2002') {
        const raced = await this.findTransaction(transactionId);
        if (raced) return this.repeatCreate(raced);
      }
      throw error;
    }
  }

  /** Completes the payment: the order becomes PAID and the student is enrolled. */
  async performTransaction(transactionId: unknown): Promise<unknown> {
    const transaction = await this.requireTransaction(transactionId);
    if (transaction.state === 'PERFORMED') return this.performedView(transaction);
    if (transaction.state !== 'CREATED') throw PaymeError.cannotPerform('transaction is cancelled');
    if (isPaymeTransactionExpired(transaction.create_time)) {
      await this.cancelExpired(transaction);
      throw PaymeError.cannotPerform('transaction timed out');
    }

    const performTime = BigInt(Date.now());
    const order = await this.prisma.$transaction(async (tx) => {
      // Conditional update: a parallel PerformTransaction for the same id performs it only once.
      const { count } = await tx.paymeTransaction.updateMany({
        where: { id: transaction.id, state: 'CREATED' },
        data: { state: 'PERFORMED', perform_time: performTime },
      });
      if (count === 0) return null;
      const paid = await tx.order.update({
        where: { id: transaction.order_id },
        data: { status: 'PAID', provider: PAYME_PROVIDER, paid_at: new Date() },
        select: { id: true, user_id: true, course_id: true, course: { select: { title: true } } },
      });
      await tx.enrollment.upsert({
        where: { user_id_course_id: { user_id: paid.user_id, course_id: paid.course_id } },
        create: { user_id: paid.user_id, course_id: paid.course_id, order_id: paid.id },
        update: { order_id: paid.id },
      });
      return paid;
    });

    if (!order) {
      const current = await this.requireTransaction(transactionId);
      if (current.state === 'PERFORMED') return this.performedView(current);
      throw PaymeError.cannotPerform('transaction is cancelled');
    }

    this.logger.log(`Order ${order.id} paid through Payme (transaction ${transaction.transaction_id})`);
    this.notifySafely(order.user_id, {
      type: 'PAYMENT_SUCCEEDED',
      title: "To'lov qabul qilindi",
      body: `"${order.course.title}" kursi uchun to'lov qabul qilindi. Kurs ochildi.`,
      data: { order_id: order.id, course_id: order.course_id },
    });
    return { transaction: transaction.id, perform_time: Number(performTime), state: PAYME_STATE_CODES.PERFORMED };
  }

  /**
   * Cancels a transaction. A created one just closes (the order stays payable); a performed one
   * is a refund: the order becomes REFUNDED and the course access is taken back.
   */
  async cancelTransaction(transactionId: unknown, reason: unknown): Promise<unknown> {
    const transaction = await this.requireTransaction(transactionId);
    if (transaction.state === 'CANCELLED' || transaction.state === 'CANCELLED_AFTER_PERFORM') {
      return this.cancelledView(transaction);
    }

    const reasonCode = typeof reason === 'number' && Number.isInteger(reason) ? reason : null;
    const refund = transaction.state === 'PERFORMED';
    const updated = await this.markCancelled(transaction, refund ? 'CANCELLED_AFTER_PERFORM' : 'CANCELLED', reasonCode);
    return this.cancelledView(updated);
  }

  async checkTransaction(transactionId: unknown): Promise<unknown> {
    const transaction = await this.requireTransaction(transactionId);
    return {
      create_time: Number(transaction.create_time),
      perform_time: Number(transaction.perform_time ?? 0),
      cancel_time: Number(transaction.cancel_time ?? 0),
      transaction: transaction.id,
      state: PAYME_STATE_CODES[transaction.state],
      reason: transaction.reason ?? null,
    };
  }

  /** Reconciliation: every transaction created in the period, cancelled ones included. */
  async getStatement(from: unknown, to: unknown): Promise<{ transactions: PaymeStatementTransaction[] }> {
    if (typeof from !== 'number' || typeof to !== 'number') throw PaymeError.invalidRequest('from/to');
    const records = await this.prisma.paymeTransaction.findMany({
      where: { create_time: { gte: BigInt(from), lte: BigInt(to) } },
      orderBy: { create_time: 'asc' },
    });
    return {
      transactions: records.map((record) => ({
        id: record.transaction_id,
        time: Number(record.time),
        amount: toTiyin(Number(record.amount)),
        account: { [this.config.accountField]: record.order_id },
        create_time: Number(record.create_time),
        perform_time: Number(record.perform_time ?? 0),
        cancel_time: Number(record.cancel_time ?? 0),
        transaction: record.id,
        state: PAYME_STATE_CODES[record.state],
        reason: record.reason ?? null,
      })),
    };
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  /**
   * Finds the order from `account`. Every failure (missing field, bad id, closed order) gives the
   * same error, so foreign order ids cannot be probed.
   */
  private async resolveOrder(account: PaymeAccount | undefined): Promise<PayableOrder> {
    const field = this.config.accountField;
    const orderId = account?.[field];
    if (typeof orderId !== 'string' || !UUID_PATTERN.test(orderId)) throw PaymeError.orderNotFound(field);

    const order = await this.prisma.order.findUnique({ where: { id: orderId }, select: orderSelect });
    if (!order || order.status === 'CANCELLED' || order.status === 'REFUNDED') throw PaymeError.orderNotFound(field);
    return order;
  }

  /** The order is unpaid and the student does not have the course yet (no double payment). */
  private async assertPayable(order: PayableOrder): Promise<void> {
    const field = this.config.accountField;
    if (order.status !== 'PENDING') throw PaymeError.orderAlreadyPaid(field);
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { user_id_course_id: { user_id: order.user_id, course_id: order.course_id } },
      select: { id: true },
    });
    if (enrollment) throw PaymeError.orderAlreadyPaid(field);
  }

  /** Returns the amount in tiyin when it equals the order amount. */
  private assertAmountMatches(order: PayableOrder, amount: unknown): number {
    if (typeof amount !== 'number' || !Number.isFinite(amount)) throw PaymeError.invalidAmount();
    const expected = toTiyin(Number(order.amount));
    if (Math.round(amount) !== expected) throw PaymeError.invalidAmount();
    return expected;
  }

  /**
   * One order may have only one open transaction. An expired one is cancelled to free the order;
   * a live one rejects the new transaction (-31051), a performed one means it is paid (-31052).
   */
  private async releaseOrRejectActive(tx: Prisma.TransactionClient, orderId: string): Promise<void> {
    const field = this.config.accountField;
    const active = await tx.paymeTransaction.findFirst({
      where: { order_id: orderId, state: { in: ['CREATED', 'PERFORMED'] } },
      orderBy: { create_time: 'desc' },
    });
    if (!active) return;
    if (active.state === 'PERFORMED') throw PaymeError.orderAlreadyPaid(field);
    if (!isPaymeTransactionExpired(active.create_time)) throw PaymeError.orderInProgress(field);
    await tx.paymeTransaction.update({
      where: { id: active.id },
      data: { state: 'CANCELLED', cancel_time: BigInt(Date.now()), reason: PAYME_TIMEOUT_CANCEL_REASON },
    });
  }

  /** Repeated CreateTransaction: only a still-open transaction is confirmed again. */
  private async repeatCreate(existing: PaymeTransaction): Promise<unknown> {
    if (existing.state !== 'CREATED') throw PaymeError.cannotPerform('transaction is not in created state');
    if (isPaymeTransactionExpired(existing.create_time)) {
      await this.cancelExpired(existing);
      throw PaymeError.cannotPerform('transaction timed out');
    }
    return this.createdView(existing);
  }

  private async cancelExpired(transaction: PaymeTransaction): Promise<void> {
    await this.markCancelled(transaction, 'CANCELLED', PAYME_TIMEOUT_CANCEL_REASON);
  }

  private async markCancelled(
    transaction: PaymeTransaction,
    state: Extract<PaymeTransactionState, 'CANCELLED' | 'CANCELLED_AFTER_PERFORM'>,
    reason: number | null,
  ): Promise<PaymeTransaction> {
    const cancelTime = BigInt(Date.now());
    const refund = state === 'CANCELLED_AFTER_PERFORM';

    const result = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.paymeTransaction.update({
        where: { id: transaction.id },
        data: { state, cancel_time: cancelTime, reason },
      });
      if (!refund) return { updated, order: null };
      const order = await tx.order.update({
        where: { id: transaction.order_id },
        data: { status: 'REFUNDED', cancelled_at: new Date() },
        select: { id: true, user_id: true, course_id: true, course: { select: { title: true } } },
      });
      await tx.enrollment.deleteMany({ where: { order_id: order.id } });
      return { updated, order };
    });

    if (result.order) {
      const { order } = result;
      this.logger.warn(`Order ${order.id} refunded through Payme (transaction ${transaction.transaction_id})`);
      this.notifySafely(order.user_id, {
        type: 'PAYMENT_REFUNDED',
        title: "To'lov qaytarildi",
        body: `"${order.course.title}" kursi uchun to'lov qaytarildi. Kursga kirish yopildi.`,
        data: { order_id: order.id, course_id: order.course_id },
      });
    }
    return result.updated;
  }

  private async findTransaction(transactionId: string): Promise<PaymeTransaction | null> {
    return this.prisma.paymeTransaction.findUnique({ where: { transaction_id: transactionId } });
  }

  private async requireTransaction(transactionId: unknown): Promise<PaymeTransaction> {
    if (typeof transactionId !== 'string' || transactionId === '') throw PaymeError.invalidRequest('id');
    const transaction = await this.findTransaction(transactionId);
    if (!transaction) throw PaymeError.transactionNotFound();
    return transaction;
  }

  /** Notification failures must never fail the Payme answer (the money has already moved). */
  private notifySafely(userId: string, input: Parameters<NotificationsService['notify']>[1]): void {
    this.notifications.notify([userId], input).catch((error: unknown) => {
      this.logger.error(`Payment notification failed: ${error instanceof Error ? error.message : String(error)}`);
    });
  }

  private createdView(transaction: PaymeTransaction): unknown {
    return {
      create_time: Number(transaction.create_time),
      transaction: transaction.id,
      state: PAYME_STATE_CODES.CREATED,
    };
  }

  private performedView(transaction: PaymeTransaction): unknown {
    return {
      transaction: transaction.id,
      perform_time: Number(transaction.perform_time ?? 0),
      state: PAYME_STATE_CODES.PERFORMED,
    };
  }

  private cancelledView(transaction: PaymeTransaction): unknown {
    return {
      transaction: transaction.id,
      cancel_time: Number(transaction.cancel_time ?? 0),
      state: PAYME_STATE_CODES[transaction.state],
    };
  }
}

/** Constant-time comparison; hashing hides the length difference too. */
function safeEqual(a: string, b: string): boolean {
  const hashA = createHash('sha256').update(a, 'utf-8').digest();
  const hashB = createHash('sha256').update(b, 'utf-8').digest();
  return timingSafeEqual(hashA, hashB);
}
