import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  AdminOrder,
  CourseAccess,
  Order,
  PaginatedResponse,
  PaymentCheckout,
  PaymeLang,
  PaymeTransactionRecord,
} from '@nestjs-template/types';
import { buildPaginationMeta } from '../../common/base/base.service';
import type { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import type { PaymeTransaction, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';
import { isStaff } from '../auth/roles';
import type { CheckoutDto, OrderQueryDto, PaymeTransactionQueryDto } from './dto/payment.dto';
import { PAYME_CONFIG, type PaymeConfig } from './payme/payme.config';
import { buildPaymeCheckoutUrl, isPaymeTransactionExpired } from './payme/payme.constants';

const orderInclude = { course: { select: { id: true, title: true } } } as const;
const adminOrderInclude = {
  ...orderInclude,
  user: { select: { id: true, full_name: true, phone: true } },
} as const;
type OrderRow = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;
type AdminOrderRow = Prisma.OrderGetPayload<{ include: typeof adminOrderInclude }>;

const ORDER_SORT_FIELDS = ['created_at', 'paid_at', 'amount'] as const;

export function toOrderResponse(row: OrderRow): Order {
  return {
    id: row.id,
    course: row.course,
    amount: Number(row.amount),
    status: row.status,
    provider: row.provider,
    paid_at: row.paid_at?.toISOString() ?? null,
    cancelled_at: row.cancelled_at?.toISOString() ?? null,
    created_at: row.created_at.toISOString(),
  };
}

export function toAdminOrderResponse(row: AdminOrderRow): AdminOrder {
  return { ...toOrderResponse(row), user: row.user };
}

const msToIso = (value: bigint | null): string | null => (value === null ? null : new Date(Number(value)).toISOString());

export function toPaymeTransactionResponse(row: PaymeTransaction): PaymeTransactionRecord {
  return {
    id: row.id,
    transaction_id: row.transaction_id,
    order_id: row.order_id,
    amount: Number(row.amount),
    state: row.state,
    create_time: msToIso(row.create_time) ?? '',
    perform_time: msToIso(row.perform_time),
    cancel_time: msToIso(row.cancel_time),
    reason: row.reason,
  };
}

/**
 * Orders and course access (BE-06, BE-11, BE-15). The money itself moves through Payme
 * (`PaymeService`); this service creates the order, builds the checkout link and answers
 * "may this student study the course".
 */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(PAYME_CONFIG) private readonly payme: PaymeConfig,
  ) {}

  /**
   * Starts (or continues) paying for a course: reuses the student's unpaid order when its amount
   * still matches the price, otherwise opens a new one, and returns the Payme checkout link.
   */
  async checkout(user: AuthUser, dto: CheckoutDto): Promise<PaymentCheckout> {
    if (!this.payme.merchantId) throw new BadRequestException('Online payment is not configured');

    const course = await this.prisma.course.findUnique({
      where: { id: dto.course_id },
      select: { id: true, price: true, is_published: true },
    });
    if (!course || !course.is_published) throw new NotFoundException(`Course #${dto.course_id} not found`);
    const price = Number(course.price);
    if (price <= 0) throw new BadRequestException(`Course #${course.id} is free, no payment is needed`);

    const enrollment = await this.prisma.enrollment.findUnique({
      where: { user_id_course_id: { user_id: user.id, course_id: course.id } },
      select: { id: true },
    });
    if (enrollment) throw new ConflictException(`Course #${course.id} is already paid`);

    const order = await this.reuseOrCreateOrder(user.id, course.id, price);
    return { order: toOrderResponse(order), checkout_url: this.checkoutUrl(order.id, price, dto.lang ?? 'uz') };
  }

  /** The student's own orders, newest first. */
  async listMine(userId: string, query: PaginationQueryDto): Promise<PaginatedResponse<Order>> {
    const { page, limit } = query;
    const where: Prisma.OrderWhereInput = { user_id: userId };
    const [rows, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        include: orderInclude,
        orderBy: { created_at: query.sort_order },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.order.count({ where }),
    ]);
    return { data: rows.map(toOrderResponse), meta: buildPaginationMeta(page, limit, total) };
  }

  /** One order: its owner or staff (staff also get the buyer). */
  async getOne(viewer: AuthUser, id: string): Promise<Order | AdminOrder> {
    const row = await this.prisma.order.findUnique({ where: { id }, include: adminOrderInclude });
    if (!row || (row.user_id !== viewer.id && !isStaff(viewer.role))) {
      throw new NotFoundException(`Order #${id} not found`);
    }
    return isStaff(viewer.role) ? toAdminOrderResponse(row) : toOrderResponse(row);
  }

  /** The student closes an unpaid order. Not allowed while Payme is in the middle of paying it. */
  async cancel(userId: string, id: string): Promise<Order> {
    const order = await this.prisma.order.findUnique({ where: { id }, select: { id: true, user_id: true, status: true } });
    if (!order || order.user_id !== userId) throw new NotFoundException(`Order #${id} not found`);
    if (order.status !== 'PENDING') throw new BadRequestException(`Order #${id} is ${order.status}, only PENDING can be cancelled`);
    if (await this.hasOpenTransaction(id)) {
      throw new ConflictException(`Order #${id} is being paid right now, try again later`);
    }
    const updated = await this.prisma.order.update({
      where: { id },
      data: { status: 'CANCELLED', cancelled_at: new Date() },
      include: orderInclude,
    });
    return toOrderResponse(updated);
  }

  /** Whether the student may study the course: free, or enrolled through a paid order. */
  async getCourseAccess(user: AuthUser, courseId: string): Promise<CourseAccess> {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true, price: true, is_published: true },
    });
    if (!course || (!course.is_published && !isStaff(user.role))) {
      throw new NotFoundException(`Course #${courseId} not found`);
    }
    const [enrollment, pending] = await Promise.all([
      this.prisma.enrollment.findUnique({
        where: { user_id_course_id: { user_id: user.id, course_id: courseId } },
        select: { created_at: true },
      }),
      this.prisma.order.findFirst({
        where: { user_id: user.id, course_id: courseId, status: 'PENDING' },
        include: orderInclude,
        orderBy: { created_at: 'desc' },
      }),
    ]);
    const price = Number(course.price);
    return {
      course_id: course.id,
      price,
      has_access: price <= 0 || enrollment !== null,
      enrolled_at: enrollment?.created_at.toISOString() ?? null,
      pending_order: enrollment ? null : pending ? toOrderResponse(pending) : null,
    };
  }

  /** For other modules (access checks): free course or an enrollment. */
  async hasAccess(userId: string, courseId: string): Promise<boolean> {
    const course = await this.prisma.course.findUnique({ where: { id: courseId }, select: { price: true } });
    if (!course) return false;
    if (Number(course.price) <= 0) return true;
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { user_id_course_id: { user_id: userId, course_id: courseId } },
      select: { id: true },
    });
    return enrollment !== null;
  }

  /** Admin: every order (filters: status, course_id, user_id; search by buyer name/phone). */
  async findAll(query: OrderQueryDto): Promise<PaginatedResponse<AdminOrder>> {
    const { page, limit, search, status, course_id, user_id } = query;
    const sortBy = query.sort_by ?? 'created_at';
    if (!(ORDER_SORT_FIELDS as readonly string[]).includes(sortBy)) {
      throw new BadRequestException(`Cannot sort orders by "${sortBy}". Allowed: ${ORDER_SORT_FIELDS.join(', ')}`);
    }
    const where: Prisma.OrderWhereInput = {
      ...(status ? { status } : {}),
      ...(course_id ? { course_id } : {}),
      ...(user_id ? { user_id } : {}),
      ...(search
        ? { user: { OR: [{ full_name: { contains: search, mode: 'insensitive' } }, { phone: { contains: search } }] } }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        include: adminOrderInclude,
        orderBy: { [sortBy]: query.sort_order },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.order.count({ where }),
    ]);
    return { data: rows.map(toAdminOrderResponse), meta: buildPaginationMeta(page, limit, total) };
  }

  /** Admin: the Payme transaction journal (filters: state, order_id; search by Payme id). */
  async findTransactions(query: PaymeTransactionQueryDto): Promise<PaginatedResponse<PaymeTransactionRecord>> {
    const { page, limit, search, state, order_id } = query;
    const where: Prisma.PaymeTransactionWhereInput = {
      ...(state ? { state } : {}),
      ...(order_id ? { order_id } : {}),
      ...(search ? { transaction_id: { contains: search } } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.paymeTransaction.findMany({
        where,
        orderBy: { create_time: query.sort_order },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.paymeTransaction.count({ where }),
    ]);
    return { data: rows.map(toPaymeTransactionResponse), meta: buildPaginationMeta(page, limit, total) };
  }

  private async reuseOrCreateOrder(userId: string, courseId: string, price: number): Promise<OrderRow> {
    const pending = await this.prisma.order.findFirst({
      where: { user_id: userId, course_id: courseId, status: 'PENDING' },
      include: orderInclude,
      orderBy: { created_at: 'desc' },
    });
    if (pending && Number(pending.amount) === price) return pending;

    if (pending) {
      // The price changed since the order was made. Payme checks the amount against the order, so
      // the old order is closed and a new one opened, unless Payme is paying it right now.
      if (await this.hasOpenTransaction(pending.id)) {
        throw new ConflictException(`Order #${pending.id} is being paid right now, try again later`);
      }
      await this.prisma.order.update({
        where: { id: pending.id },
        data: { status: 'CANCELLED', cancelled_at: new Date() },
      });
    }

    return this.prisma.order.create({
      data: { user_id: userId, course_id: courseId, amount: price },
      include: orderInclude,
    });
  }

  /** A created, not yet expired Payme transaction exists for the order. */
  private async hasOpenTransaction(orderId: string): Promise<boolean> {
    const open = await this.prisma.paymeTransaction.findFirst({
      where: { order_id: orderId, state: 'CREATED' },
      select: { create_time: true },
      orderBy: { create_time: 'desc' },
    });
    return open !== null && !isPaymeTransactionExpired(open.create_time);
  }

  private checkoutUrl(orderId: string, amountInSom: number, lang: PaymeLang): string {
    return buildPaymeCheckoutUrl({
      merchantId: this.payme.merchantId ?? '',
      accountField: this.payme.accountField,
      orderId,
      amountInSom,
      lang,
      checkoutUrl: this.payme.checkoutUrl,
      returnUrl: this.payme.returnUrl,
    });
  }
}
