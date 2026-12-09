import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { ClickTransaction } from '../../../generated/prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { OrderPaymentService, type SettledOrder } from '../order-payment.service';
import { CLICK_CONFIG, type ClickConfig, isClickConfigured } from './click.config';
import {
  CLICK_ERROR_NOTES,
  CLICK_PROVIDER,
  ClickAction,
  ClickErrorCode,
  type ClickRequest,
  type ClickResponse,
  isClickSignValid,
} from './click.constants';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIGITS = /^\d+$/;

/** Thrown inside the complete transaction to roll it back. */
class OrderNotPendingError extends Error {}

/**
 * Click Shop API (BE-08). Click's server calls us twice per payment:
 *
 *   1. Prepare (action=0): may this order be paid with this amount? We save the transaction and
 *      answer with its id (`merchant_prepare_id`);
 *   2. Complete (action=1): the money was taken (or `error` < 0: it failed). We mark the order
 *      PAID and open the course, answering with `merchant_confirm_id`.
 *
 * Both are signed with md5 (`sign_string`) and are idempotent: a repeated request gets the same
 * answer. Every answer is HTTP 200 with `error` 0 or a negative code.
 */
@Injectable()
export class ClickService implements OnModuleInit {
  private readonly logger = new Logger(ClickService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly orderPayment: OrderPaymentService,
    @Inject(CLICK_CONFIG) private readonly config: ClickConfig,
  ) {}

  onModuleInit(): void {
    if (!isClickConfigured(this.config)) {
      this.logger.warn('Click is not configured (CLICK_SERVICE_ID, CLICK_MERCHANT_ID, CLICK_SECRET_KEY); Click payments are off');
    }
  }

  async prepare(request: ClickRequest): Promise<ClickResponse> {
    const failure = this.checkRequest(request, ClickAction.PREPARE);
    if (failure !== null) return this.answer(request, failure);

    const clickTransId = BigInt(request.click_trans_id ?? '0');
    const existing = await this.prisma.clickTransaction.findUnique({ where: { click_trans_id: clickTransId } });
    if (existing) {
      if (existing.state === 'COMPLETED') return this.answer(request, ClickErrorCode.ALREADY_PAID);
      if (existing.state === 'CANCELLED') return this.answer(request, ClickErrorCode.TRANSACTION_CANCELLED);
      return this.answer(request, ClickErrorCode.SUCCESS, { merchant_prepare_id: existing.id });
    }

    const orderError = await this.checkOrder(request);
    if (orderError !== null) return this.answer(request, orderError);

    try {
      const created = await this.prisma.clickTransaction.create({
        data: {
          click_trans_id: clickTransId,
          click_paydoc_id: BigInt(request.click_paydoc_id ?? '0'),
          order_id: request.merchant_trans_id ?? '',
          amount: Number(request.amount),
          sign_time: request.sign_time ?? '',
        },
      });
      return this.answer(request, ClickErrorCode.SUCCESS, { merchant_prepare_id: created.id });
    } catch (error) {
      // The same click_trans_id raced with itself: answer like a repeated request.
      if ((error as { code?: unknown } | null)?.code === 'P2002') {
        const raced = await this.prisma.clickTransaction.findUnique({ where: { click_trans_id: clickTransId } });
        if (raced?.state === 'PREPARED') return this.answer(request, ClickErrorCode.SUCCESS, { merchant_prepare_id: raced.id });
      }
      throw error;
    }
  }

  async complete(request: ClickRequest): Promise<ClickResponse> {
    const failure = this.checkRequest(request, ClickAction.COMPLETE);
    if (failure !== null) return this.answer(request, failure);
    if (!DIGITS.test(request.merchant_prepare_id ?? '')) return this.answer(request, ClickErrorCode.TRANSACTION_NOT_FOUND);

    const transaction = await this.prisma.clickTransaction.findUnique({ where: { id: Number(request.merchant_prepare_id) } });
    if (
      !transaction ||
      transaction.click_trans_id !== BigInt(request.click_trans_id ?? '0') ||
      transaction.order_id !== request.merchant_trans_id
    ) {
      return this.answer(request, ClickErrorCode.TRANSACTION_NOT_FOUND);
    }
    if (transaction.state === 'COMPLETED') {
      return this.answer(request, ClickErrorCode.ALREADY_PAID, { merchant_confirm_id: transaction.id });
    }
    if (transaction.state === 'CANCELLED') return this.answer(request, ClickErrorCode.TRANSACTION_CANCELLED);
    if (!this.amountMatches(Number(transaction.amount), request.amount)) {
      return this.answer(request, ClickErrorCode.INCORRECT_AMOUNT);
    }

    // Click says the payment failed on its side: close the transaction, the order stays payable.
    const clickError = Number(request.error ?? '0');
    if (Number.isFinite(clickError) && clickError < 0) {
      await this.cancel(transaction, clickError);
      return this.answer(request, ClickErrorCode.TRANSACTION_CANCELLED);
    }

    let order: SettledOrder | null;
    try {
      order = await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.clickTransaction.updateMany({
          where: { id: transaction.id, state: 'PREPARED' },
          data: { state: 'COMPLETED', completed_at: new Date(), error: clickError || 0 },
        });
        if (count === 0) return null;
        const paid = await this.orderPayment.markPaid(tx, transaction.order_id, CLICK_PROVIDER);
        if (!paid) throw new OrderNotPendingError();
        return paid;
      });
    } catch (error) {
      if (!(error instanceof OrderNotPendingError)) throw error;
      // Paid another way (Payme) meanwhile: refuse, so Click returns the money.
      await this.cancel(transaction, ClickErrorCode.ALREADY_PAID);
      return this.answer(request, ClickErrorCode.ALREADY_PAID);
    }

    if (!order) {
      // A parallel Complete for the same transaction won the race.
      const current = await this.prisma.clickTransaction.findUnique({ where: { id: transaction.id } });
      return current?.state === 'COMPLETED'
        ? this.answer(request, ClickErrorCode.ALREADY_PAID, { merchant_confirm_id: transaction.id })
        : this.answer(request, ClickErrorCode.TRANSACTION_CANCELLED);
    }

    this.logger.log(`Order ${order.id} paid through Click (transaction ${transaction.click_trans_id})`);
    this.orderPayment.notifyPaid(order);
    return this.answer(request, ClickErrorCode.SUCCESS, { merchant_confirm_id: transaction.id });
  }

  // ---------------------------------------------------------------------------

  /** Configuration, required fields, service id, action and signature. */
  private checkRequest(request: ClickRequest, action: number): number | null {
    const secretKey = this.config.secretKey;
    if (!secretKey || !this.config.serviceId) {
      this.logger.error('Click is not configured: every Click request is refused');
      return ClickErrorCode.SIGN_CHECK_FAILED;
    }
    const required: (keyof ClickRequest)[] = [
      'click_trans_id',
      'service_id',
      'click_paydoc_id',
      'merchant_trans_id',
      'amount',
      'action',
      'sign_time',
      'sign_string',
    ];
    if (required.some((field) => typeof request[field] !== 'string' || request[field] === '')) {
      return ClickErrorCode.BAD_REQUEST;
    }
    if (!DIGITS.test(request.click_trans_id ?? '') || !DIGITS.test(request.click_paydoc_id ?? '')) {
      return ClickErrorCode.BAD_REQUEST;
    }
    if (!isClickSignValid(request, secretKey)) {
      this.logger.warn('Click request refused: wrong signature');
      return ClickErrorCode.SIGN_CHECK_FAILED;
    }
    if (request.service_id !== this.config.serviceId) return ClickErrorCode.BAD_REQUEST;
    if (request.action !== String(action)) return ClickErrorCode.ACTION_NOT_FOUND;
    const amount = Number(request.amount);
    if (!Number.isFinite(amount) || amount <= 0) return ClickErrorCode.INCORRECT_AMOUNT;
    return null;
  }

  /** The order exists, is payable and the amount equals it. */
  private async checkOrder(request: ClickRequest): Promise<number | null> {
    const orderId = request.merchant_trans_id ?? '';
    if (!UUID_PATTERN.test(orderId)) return ClickErrorCode.ORDER_NOT_FOUND;
    const order = await this.orderPayment.findOpenOrder(orderId);
    if (!order) return ClickErrorCode.ORDER_NOT_FOUND;
    const payability = await this.orderPayment.payability(order);
    if (payability === 'paid') return ClickErrorCode.ALREADY_PAID;
    if (payability === 'blocked') return ClickErrorCode.ORDER_NOT_FOUND;
    if (!this.amountMatches(Number(order.amount), request.amount)) return ClickErrorCode.INCORRECT_AMOUNT;
    return null;
  }

  private amountMatches(expected: number, raw: string | undefined): boolean {
    const amount = Number(raw);
    return Number.isFinite(amount) && Math.round(amount * 100) === Math.round(expected * 100);
  }

  private async cancel(transaction: ClickTransaction, error: number): Promise<void> {
    await this.prisma.clickTransaction.updateMany({
      where: { id: transaction.id, state: 'PREPARED' },
      data: { state: 'CANCELLED', cancelled_at: new Date(), error },
    });
  }

  private answer(
    request: ClickRequest,
    error: number,
    ids: { merchant_prepare_id?: number; merchant_confirm_id?: number } = {},
  ): ClickResponse {
    const clickTransId = DIGITS.test(request.click_trans_id ?? '') ? Number(request.click_trans_id) : null;
    if (error !== ClickErrorCode.SUCCESS) {
      this.logger.warn(`Click ${request.action === '1' ? 'Complete' : 'Prepare'} refused: ${error} (${request.click_trans_id ?? '-'})`);
    }
    return {
      click_trans_id: clickTransId,
      merchant_trans_id: request.merchant_trans_id ?? null,
      ...ids,
      error,
      error_note: CLICK_ERROR_NOTES[error] ?? 'Error',
    };
  }
}
