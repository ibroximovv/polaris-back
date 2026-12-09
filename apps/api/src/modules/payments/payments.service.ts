import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  AdminInstallmentPlan,
  AdminOrder,
  AdminOrderCheckout,
  ClickTransactionRecord,
  CourseAccess,
  InstallmentPlan,
  Order,
  PaginatedResponse,
  PaymentCheckout,
  PaymentProvider,
  PaymeLang,
  PaymeTransactionRecord,
} from '@nestjs-template/types';
import { buildPaginationMeta } from '../../common/base/base.service';
import type { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import type { ClickTransaction, PaymeTransaction, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';
import { isStaff } from '../auth/roles';
import { CourseAccessService } from './access/course-access.service';
import { INSTALLMENT_CONFIG, type InstallmentConfig } from './access/installment.config';
import { CLICK_CONFIG, type ClickConfig, isClickConfigured } from './click/click.config';
import { buildClickCheckoutUrl } from './click/click.constants';
import type {
  AdminCreateOrderDto,
  CheckoutDto,
  ClickTransactionQueryDto,
  InstallmentPlanQueryDto,
  OrderQueryDto,
  PayOrderDto,
  PaymeTransactionQueryDto,
} from './dto/payment.dto';
import { installmentDueDate, installmentOptions, isPastGrace, splitInstallments } from './installments.utils';
import { OrderPaymentService } from './order-payment.service';
import { PAYME_CONFIG, type PaymeConfig } from './payme/payme.config';
import { buildPaymeCheckoutUrl, isPaymeTransactionExpired, toTiyin } from './payme/payme.constants';

const orderInclude = { course: { select: { id: true, title: true } } } as const;
const adminOrderInclude = {
  ...orderInclude,
  user: { select: { id: true, full_name: true, phone: true } },
} as const;
type OrderRow = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;
type AdminOrderRow = Prisma.OrderGetPayload<{ include: typeof adminOrderInclude }>;

const planInclude = {
  course: { select: { id: true, title: true } },
  orders: { include: orderInclude, orderBy: { installment_number: 'asc' } },
} as const;
const adminPlanInclude = {
  ...planInclude,
  user: { select: { id: true, full_name: true, phone: true } },
} as const;
type PlanRow = Prisma.InstallmentPlanGetPayload<{ include: typeof planInclude }>;
type AdminPlanRow = Prisma.InstallmentPlanGetPayload<{ include: typeof adminPlanInclude }>;

const ORDER_SORT_FIELDS = ['created_at', 'paid_at', 'amount', 'due_date'] as const;

/** A Click transaction prepared this recently may still be completed: its order is "being paid". */
const CLICK_PREPARE_WINDOW_MS = 30 * 60 * 1000;

export function toOrderResponse(row: OrderRow): Order {
  return {
    id: row.id,
    course: row.course,
    amount: Number(row.amount),
    status: row.status,
    provider: row.provider,
    plan_id: row.plan_id,
    installment_number: row.installment_number,
    due_date: row.due_date?.toISOString() ?? null,
    paid_at: row.paid_at?.toISOString() ?? null,
    cancelled_at: row.cancelled_at?.toISOString() ?? null,
    created_at: row.created_at.toISOString(),
  };
}

export function toAdminOrderResponse(row: AdminOrderRow): AdminOrder {
  return { ...toOrderResponse(row), user: row.user };
}

export function toPlanResponse(row: PlanRow, config: InstallmentConfig, now: Date = new Date()): InstallmentPlan {
  const pending = row.orders.filter((order) => order.status === 'PENDING');
  const next = row.status === 'ACTIVE' ? (pending[0] ?? null) : null;
  const active = row.status === 'ACTIVE';
  return {
    id: row.id,
    course: row.course,
    months: row.months,
    total_amount: Number(row.total_amount),
    paid_amount: row.orders.filter((order) => order.status === 'PAID').reduce((sum, order) => sum + Number(order.amount), 0),
    status: row.status,
    installments: row.orders.map(toOrderResponse),
    next_installment: next ? toOrderResponse(next) : null,
    is_overdue: active && pending.some((order) => order.due_date !== null && order.due_date < now),
    access_locked:
      active &&
      config.lockOverdue &&
      pending.some((order) => order.due_date !== null && isPastGrace(order.due_date, config.graceDays, now)),
    created_at: row.created_at.toISOString(),
    completed_at: row.completed_at?.toISOString() ?? null,
    cancelled_at: row.cancelled_at?.toISOString() ?? null,
  };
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

export function toClickTransactionResponse(row: ClickTransaction): ClickTransactionRecord {
  return {
    id: row.id,
    click_trans_id: row.click_trans_id.toString(),
    click_paydoc_id: row.click_paydoc_id.toString(),
    order_id: row.order_id,
    amount: Number(row.amount),
    state: row.state,
    error: row.error,
    created_at: row.created_at.toISOString(),
    completed_at: row.completed_at?.toISOString() ?? null,
    cancelled_at: row.cancelled_at?.toISOString() ?? null,
  };
}

interface CheckoutCourse {
  id: string;
  price: number;
}

/**
 * Orders, installment plans and course access (BE-06, BE-07, BE-11, BE-15). The money itself
 * moves through Payme (`PaymeService`) and Click (`ClickService`); this service opens orders,
 * builds checkout links and answers "may this student study the course".
 */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: CourseAccessService,
    private readonly orderPayment: OrderPaymentService,
    @Inject(PAYME_CONFIG) private readonly payme: PaymeConfig,
    @Inject(CLICK_CONFIG) private readonly click: ClickConfig,
    @Inject(INSTALLMENT_CONFIG) private readonly installments: InstallmentConfig,
  ) {}

  /**
   * Starts (or continues) paying for a course, in full or in `months` parts. Reuses the unpaid
   * order / plan when nothing changed, otherwise closes it and opens a new one. Returns the link
   * for the order to pay now (the first month of a plan).
   */
  async checkout(user: AuthUser, dto: CheckoutDto): Promise<PaymentCheckout> {
    const provider = dto.provider ?? 'payme';
    this.assertProviderReady(provider);

    const course = await this.prisma.course.findUnique({
      where: { id: dto.course_id },
      select: { id: true, price: true, is_published: true, installment_months: true },
    });
    if (!course || !course.is_published) throw new NotFoundException(`Course #${dto.course_id} not found`);
    const price = Number(course.price);
    if (price <= 0) throw new BadRequestException(`Course #${course.id} is free, no payment is needed`);
    await this.assertNotEnrolled(user.id, course.id);

    const months = dto.months ?? 1;
    const lang = dto.lang ?? 'uz';
    if (months > 1) {
      if (!course.installment_months.includes(months)) {
        const allowed = course.installment_months.length > 0 ? course.installment_months.join(', ') : 'none';
        throw new BadRequestException(`Course #${course.id} cannot be paid in ${months} months. Allowed: ${allowed}`);
      }
      const plan = await this.reuseOrCreatePlan(user.id, { id: course.id, price }, months);
      const first = plan.orders[0];
      return {
        order: toOrderResponse(first),
        provider,
        checkout_url: this.checkoutUrl(first.id, Number(first.amount), provider, lang),
        plan: toPlanResponse(plan, this.installments),
      };
    }

    const order = await this.reuseOrCreateOrder(user.id, { id: course.id, price });
    return { order: toOrderResponse(order), provider, checkout_url: this.checkoutUrl(order.id, price, provider, lang), plan: null };
  }

  /**
   * Link to pay one of the student's own unpaid orders: "Pay next month" of a plan (FE-11), or
   * continuing an unpaid full order. Installments are paid in order.
   */
  async payOrder(user: AuthUser, id: string, dto: PayOrderDto): Promise<PaymentCheckout> {
    const provider = dto.provider ?? 'payme';
    this.assertProviderReady(provider);

    const row = await this.prisma.order.findUnique({ where: { id }, include: orderInclude });
    if (!row || row.user_id !== user.id) throw new NotFoundException(`Order #${id} not found`);
    if (row.status !== 'PENDING') throw new BadRequestException(`Order #${id} is ${row.status}, only PENDING can be paid`);

    const payable = await this.orderPayment.findOpenOrder(id);
    const payability = payable ? await this.orderPayment.payability(payable) : 'blocked';
    if (payability === 'paid') throw new ConflictException(`Course #${row.course_id} is already paid`);
    if (payability === 'blocked') {
      throw new BadRequestException(`Order #${id} cannot be paid now: pay the earlier installments first`);
    }

    const plan = row.plan_id
      ? await this.prisma.installmentPlan.findUnique({ where: { id: row.plan_id }, include: planInclude })
      : null;
    return {
      order: toOrderResponse(row),
      provider,
      checkout_url: this.checkoutUrl(row.id, Number(row.amount), provider, dto.lang ?? 'uz'),
      plan: plan ? toPlanResponse(plan, this.installments) : null,
    };
  }

  /**
   * Staff: opens (or reuses) an unpaid order for a course, for Payme sandbox tests and Payme
   * moderation. Works for unpublished courses too, so a hidden test course can be used. Returns
   * the `account` object and the amount in tiyin to enter in the Payme sandbox.
   */
  async createForPayme(staff: AuthUser, dto: AdminCreateOrderDto): Promise<AdminOrderCheckout> {
    if (!this.payme.merchantId) throw new BadRequestException('Online payment is not configured');

    const userId = dto.user_id ?? staff.id;
    const [course, user] = await Promise.all([
      this.prisma.course.findUnique({ where: { id: dto.course_id }, select: { id: true, price: true } }),
      this.prisma.user.findUnique({ where: { id: userId }, select: { id: true } }),
    ]);
    if (!course) throw new NotFoundException(`Course #${dto.course_id} not found`);
    if (!user) throw new NotFoundException(`User #${userId} not found`);
    const price = Number(course.price);
    if (price <= 0) throw new BadRequestException(`Course #${course.id} is free, set a price to test payments`);

    const enrollment = await this.prisma.enrollment.findUnique({
      where: { user_id_course_id: { user_id: userId, course_id: course.id } },
      select: { id: true },
    });
    if (enrollment) {
      throw new ConflictException(`User #${userId} already has course #${course.id}; refund it in Payme or use another user`);
    }

    const order = await this.reuseOrCreateOrder(userId, { id: course.id, price });
    const full = await this.prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: adminOrderInclude });
    return {
      order: toAdminOrderResponse(full),
      checkout_url: this.checkoutUrl(order.id, price, 'payme', dto.lang ?? 'uz'),
      payme: { account: { [this.payme.accountField]: order.id }, amount: toTiyin(price) },
    };
  }

  /** The student's own orders, newest first. */
  async listMine(userId: string, query: PaginationQueryDto): Promise<PaginatedResponse<Order>> {
    const { page, limit } = query;
    const where: Prisma.OrderWhereInput = { user_id: userId };
    const [rows, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        include: orderInclude,
        orderBy: [{ created_at: query.sort_order }, { installment_number: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.order.count({ where }),
    ]);
    return { data: rows.map(toOrderResponse), meta: buildPaginationMeta(page, limit, total) };
  }

  /** The student's installment plans with every month (FE-10), newest first. */
  async listMyPlans(userId: string): Promise<InstallmentPlan[]> {
    const rows = await this.prisma.installmentPlan.findMany({
      where: { user_id: userId, status: { in: ['ACTIVE', 'COMPLETED'] } },
      include: planInclude,
      orderBy: { created_at: 'desc' },
    });
    return rows.map((row) => toPlanResponse(row, this.installments));
  }

  /** One plan: its owner or staff (staff also get the buyer). */
  async getPlan(viewer: AuthUser, id: string): Promise<InstallmentPlan | AdminInstallmentPlan> {
    const row = await this.prisma.installmentPlan.findUnique({ where: { id }, include: adminPlanInclude });
    if (!row || (row.user_id !== viewer.id && !isStaff(viewer.role))) {
      throw new NotFoundException(`Installment plan #${id} not found`);
    }
    const plan = toPlanResponse(row, this.installments);
    return isStaff(viewer.role) ? { ...plan, user: row.user } : plan;
  }

  /** One order: its owner or staff (staff also get the buyer). */
  async getOne(viewer: AuthUser, id: string): Promise<Order | AdminOrder> {
    const row = await this.prisma.order.findUnique({ where: { id }, include: adminOrderInclude });
    if (!row || (row.user_id !== viewer.id && !isStaff(viewer.role))) {
      throw new NotFoundException(`Order #${id} not found`);
    }
    return isStaff(viewer.role) ? toAdminOrderResponse(row) : toOrderResponse(row);
  }

  /**
   * The student closes an unpaid order. For an installment this closes the whole plan, and only
   * before its first payment. Not allowed while a payment system is in the middle of paying it.
   */
  async cancel(userId: string, id: string): Promise<Order> {
    const order = await this.prisma.order.findUnique({
      where: { id },
      select: { id: true, user_id: true, status: true, plan_id: true },
    });
    if (!order || order.user_id !== userId) throw new NotFoundException(`Order #${id} not found`);
    if (order.status !== 'PENDING') throw new BadRequestException(`Order #${id} is ${order.status}, only PENDING can be cancelled`);

    if (order.plan_id) {
      const paid = await this.prisma.order.count({ where: { plan_id: order.plan_id, status: 'PAID' } });
      if (paid > 0) {
        throw new BadRequestException(`Installment plan #${order.plan_id} has paid months and cannot be cancelled`);
      }
      await this.cancelPlan(order.plan_id);
    } else {
      if (await this.hasOpenTransaction(id)) {
        throw new ConflictException(`Order #${id} is being paid right now, try again later`);
      }
      await this.prisma.order.update({ where: { id }, data: { status: 'CANCELLED', cancelled_at: new Date() } });
    }
    const updated = await this.prisma.order.findUniqueOrThrow({ where: { id }, include: orderInclude });
    return toOrderResponse(updated);
  }

  /** Whether the student may study the course, and how to pay for it. */
  async getCourseAccess(user: AuthUser, courseId: string): Promise<CourseAccess> {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true, price: true, is_published: true, installment_months: true },
    });
    if (!course || (!course.is_published && !isStaff(user.role))) {
      throw new NotFoundException(`Course #${courseId} not found`);
    }
    const [state, pending, plan] = await Promise.all([
      this.access.getState(user.id, courseId),
      this.prisma.order.findFirst({
        where: { user_id: user.id, course_id: courseId, status: 'PENDING', plan_id: null },
        include: orderInclude,
        orderBy: { created_at: 'desc' },
      }),
      this.prisma.installmentPlan.findFirst({
        where: { user_id: user.id, course_id: courseId, status: { in: ['ACTIVE', 'COMPLETED'] } },
        include: planInclude,
        orderBy: { created_at: 'desc' },
      }),
    ]);
    const price = Number(course.price);
    const staff = isStaff(user.role) && !state.has_access;
    return {
      course_id: course.id,
      price,
      has_access: state.has_access || staff,
      reason: staff ? 'staff' : state.reason,
      enrolled_at: state.enrolled_at?.toISOString() ?? null,
      pending_order: state.enrolled_at || !pending ? null : toOrderResponse(pending),
      plan: plan ? toPlanResponse(plan, this.installments) : null,
      installment_options: installmentOptions(price, course.installment_months),
    };
  }

  /** For other modules: free course, or paid without a locking debt. */
  hasAccess(userId: string, courseId: string): Promise<boolean> {
    return this.access.hasAccess(userId, courseId);
  }

  /** Admin: every order (filters: status, course_id, user_id, plan_id, overdue; search by buyer name/phone). */
  async findAll(query: OrderQueryDto): Promise<PaginatedResponse<AdminOrder>> {
    const { page, limit, search, status, course_id, user_id, plan_id, overdue } = query;
    const sortBy = query.sort_by ?? 'created_at';
    if (!(ORDER_SORT_FIELDS as readonly string[]).includes(sortBy)) {
      throw new BadRequestException(`Cannot sort orders by "${sortBy}". Allowed: ${ORDER_SORT_FIELDS.join(', ')}`);
    }
    const where: Prisma.OrderWhereInput = {
      ...(status ? { status } : {}),
      ...(course_id ? { course_id } : {}),
      ...(user_id ? { user_id } : {}),
      ...(plan_id ? { plan_id } : {}),
      ...(overdue ? { status: 'PENDING', due_date: { lt: new Date() }, plan: { status: 'ACTIVE' } } : {}),
      ...(search ? { user: this.userSearch(search) } : {}),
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

  /** Admin: installment plans (filters: status, course_id, user_id, overdue = debtors; search by buyer). */
  async findPlans(query: InstallmentPlanQueryDto): Promise<PaginatedResponse<AdminInstallmentPlan>> {
    const { page, limit, search, status, course_id, user_id, overdue } = query;
    const where: Prisma.InstallmentPlanWhereInput = {
      ...(status ? { status } : {}),
      ...(course_id ? { course_id } : {}),
      ...(user_id ? { user_id } : {}),
      ...(overdue ? { status: 'ACTIVE', orders: { some: { status: 'PENDING', due_date: { lt: new Date() } } } } : {}),
      ...(search ? { user: this.userSearch(search) } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.installmentPlan.findMany({
        where,
        include: adminPlanInclude,
        orderBy: { created_at: query.sort_order },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.installmentPlan.count({ where }),
    ]);
    const data = rows.map((row: AdminPlanRow) => ({ ...toPlanResponse(row, this.installments), user: row.user }));
    return { data, meta: buildPaginationMeta(page, limit, total) };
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

  /** Admin: the Click transaction journal (filters: state, order_id; search by Click id). */
  async findClickTransactions(query: ClickTransactionQueryDto): Promise<PaginatedResponse<ClickTransactionRecord>> {
    const { page, limit, search, state, order_id } = query;
    if (search !== undefined && !/^\d+$/.test(search)) {
      throw new BadRequestException('Search Click transactions by their numeric click_trans_id');
    }
    const where: Prisma.ClickTransactionWhereInput = {
      ...(state ? { state } : {}),
      ...(order_id ? { order_id } : {}),
      ...(search ? { click_trans_id: BigInt(search) } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.clickTransaction.findMany({
        where,
        orderBy: { created_at: query.sort_order },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.clickTransaction.count({ where }),
    ]);
    return { data: rows.map(toClickTransactionResponse), meta: buildPaginationMeta(page, limit, total) };
  }

  // ---------------------------------------------------------------------------

  private userSearch(search: string): Prisma.UserWhereInput {
    return { OR: [{ full_name: { contains: search, mode: 'insensitive' } }, { phone: { contains: search } }] };
  }

  private assertProviderReady(provider: PaymentProvider): void {
    const ready = provider === 'click' ? isClickConfigured(this.click) : Boolean(this.payme.merchantId);
    if (!ready) throw new BadRequestException(`Online payment with ${provider} is not configured`);
  }

  private async assertNotEnrolled(userId: string, courseId: string): Promise<void> {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { user_id_course_id: { user_id: userId, course_id: courseId } },
      select: { id: true },
    });
    if (!enrollment) return;
    const plan = await this.prisma.installmentPlan.findFirst({
      where: { user_id: userId, course_id: courseId, status: 'ACTIVE' },
      select: { id: true },
    });
    throw new ConflictException(
      plan
        ? `Course #${courseId} is being paid in installments (plan #${plan.id}); pay the next month with POST /payments/orders/:id/pay`
        : `Course #${courseId} is already paid`,
    );
  }

  /** Reuses the unpaid full order when its amount still matches the price; closes other unpaid payments. */
  private async reuseOrCreateOrder(userId: string, course: CheckoutCourse): Promise<OrderRow> {
    const pending = await this.prisma.order.findFirst({
      where: { user_id: userId, course_id: course.id, status: 'PENDING', plan_id: null },
      include: orderInclude,
      orderBy: { created_at: 'desc' },
    });
    const keep = pending && Number(pending.amount) === course.price ? pending : null;
    await this.closeUnpaid(userId, course.id, { orderId: keep?.id });
    if (keep) return keep;

    return this.prisma.order.create({
      data: { user_id: userId, course_id: course.id, amount: course.price },
      include: orderInclude,
    });
  }

  /** Reuses the unpaid plan with the same months and total; closes other unpaid payments. */
  private async reuseOrCreatePlan(userId: string, course: CheckoutCourse, months: number): Promise<PlanRow> {
    const existing = await this.prisma.installmentPlan.findFirst({
      where: { user_id: userId, course_id: course.id, status: 'ACTIVE' },
      include: planInclude,
      orderBy: { created_at: 'desc' },
    });
    const keep = existing && existing.months === months && Number(existing.total_amount) === course.price ? existing : null;
    await this.closeUnpaid(userId, course.id, { planId: keep?.id });
    if (keep) return keep;

    const start = new Date();
    const parts = splitInstallments(course.price, months);
    return this.prisma.installmentPlan.create({
      data: {
        user_id: userId,
        course_id: course.id,
        months,
        total_amount: course.price,
        orders: {
          create: parts.map((amount, index) => ({
            user_id: userId,
            course_id: course.id,
            amount,
            installment_number: index + 1,
            due_date: installmentDueDate(start, index + 1),
          })),
        },
      },
      include: planInclude,
    });
  }

  /**
   * Before a new way of paying is opened, the student's other unpaid payments of the course are
   * closed (an unpaid full order, a plan without any paid month), unless one is being paid now.
   */
  private async closeUnpaid(userId: string, courseId: string, keep: { orderId?: string; planId?: string }): Promise<void> {
    const [orders, plans] = await Promise.all([
      this.prisma.order.findMany({
        where: { user_id: userId, course_id: courseId, status: 'PENDING', plan_id: null, ...(keep.orderId ? { id: { not: keep.orderId } } : {}) },
        select: { id: true },
      }),
      this.prisma.installmentPlan.findMany({
        where: { user_id: userId, course_id: courseId, status: 'ACTIVE', ...(keep.planId ? { id: { not: keep.planId } } : {}) },
        select: { id: true },
      }),
    ]);
    for (const order of orders) {
      if (await this.hasOpenTransaction(order.id)) {
        throw new ConflictException(`Order #${order.id} is being paid right now, try again later`);
      }
    }
    for (const plan of plans) {
      // An active plan without an enrollment has no paid month (checked by assertNotEnrolled).
      await this.cancelPlan(plan.id);
    }
    if (orders.length > 0) {
      await this.prisma.order.updateMany({
        where: { id: { in: orders.map((order) => order.id) } },
        data: { status: 'CANCELLED', cancelled_at: new Date() },
      });
    }
  }

  /** Closes a plan that has no paid month, with its unpaid months. */
  private async cancelPlan(planId: string): Promise<void> {
    const orders = await this.prisma.order.findMany({ where: { plan_id: planId, status: 'PENDING' }, select: { id: true } });
    for (const order of orders) {
      if (await this.hasOpenTransaction(order.id)) {
        throw new ConflictException(`Order #${order.id} is being paid right now, try again later`);
      }
    }
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.order.updateMany({ where: { plan_id: planId, status: 'PENDING' }, data: { status: 'CANCELLED', cancelled_at: now } }),
      this.prisma.installmentPlan.update({ where: { id: planId }, data: { status: 'CANCELLED', cancelled_at: now } }),
    ]);
  }

  /** A payment system is paying the order now: an unexpired Payme transaction or a fresh Click prepare. */
  private async hasOpenTransaction(orderId: string): Promise<boolean> {
    const [payme, click] = await Promise.all([
      this.prisma.paymeTransaction.findFirst({
        where: { order_id: orderId, state: 'CREATED' },
        select: { create_time: true },
        orderBy: { create_time: 'desc' },
      }),
      this.prisma.clickTransaction.findFirst({
        where: { order_id: orderId, state: 'PREPARED', created_at: { gt: new Date(Date.now() - CLICK_PREPARE_WINDOW_MS) } },
        select: { id: true },
      }),
    ]);
    return (payme !== null && !isPaymeTransactionExpired(payme.create_time)) || click !== null;
  }

  private checkoutUrl(orderId: string, amountInSom: number, provider: PaymentProvider, lang: PaymeLang): string {
    if (provider === 'click') {
      return buildClickCheckoutUrl({
        checkoutUrl: this.click.checkoutUrl,
        serviceId: this.click.serviceId ?? '',
        merchantId: this.click.merchantId ?? '',
        merchantUserId: this.click.merchantUserId,
        orderId,
        amountInSom,
        returnUrl: this.click.returnUrl,
      });
    }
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
