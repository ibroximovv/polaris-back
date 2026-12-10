import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';

/** What a payment provider needs to check an order and show it on the receipt. */
export const payableOrderSelect = {
  id: true,
  user_id: true,
  course_id: true,
  amount: true,
  status: true,
  plan_id: true,
  installment_number: true,
  course: { select: { title: true } },
  plan: { select: { status: true, months: true } },
} as const;
export type PayableOrder = Prisma.OrderGetPayload<{ select: typeof payableOrderSelect }>;

/**
 * - `ok`: may be paid now;
 * - `paid`: already paid, or the student already has the course;
 * - `blocked`: an earlier installment is unpaid, or the plan is closed.
 */
export type Payability = 'ok' | 'paid' | 'blocked';

const paidOrderSelect = {
  id: true,
  user_id: true,
  course_id: true,
  plan_id: true,
  installment_number: true,
  course: { select: { title: true } },
  plan: { select: { months: true } },
} as const;
export type SettledOrder = Prisma.OrderGetPayload<{ select: typeof paidOrderSelect }>;

/**
 * Provider-neutral bookkeeping of an order (Payme, Click): may it be paid, mark it paid (opens
 * the course, moves the installment plan on), mark it refunded (closes the course).
 */
@Injectable()
export class OrderPaymentService {
  private readonly logger = new Logger(OrderPaymentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /** The order, unless it is missing or closed (cancelled, refunded). */
  async findOpenOrder(orderId: string): Promise<PayableOrder | null> {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, select: payableOrderSelect });
    if (!order || order.status === 'CANCELLED' || order.status === 'REFUNDED') return null;
    return order;
  }

  async payability(order: PayableOrder): Promise<Payability> {
    if (order.status !== 'PENDING') return 'paid';
    const enrolled =
      (await this.prisma.enrollment.findUnique({
        where: { user_id_course_id: { user_id: order.user_id, course_id: order.course_id } },
        select: { id: true },
      })) !== null;

    if (!order.plan_id) return enrolled ? 'paid' : 'ok';
    if (order.plan?.status !== 'ACTIVE') return 'blocked';
    if (order.installment_number === 1) return enrolled ? 'paid' : 'ok';
    const earlierUnpaid = await this.prisma.order.count({
      where: { plan_id: order.plan_id, status: 'PENDING', installment_number: { lt: order.installment_number ?? 0 } },
    });
    return earlierUnpaid > 0 ? 'blocked' : 'ok';
  }

  /**
   * Inside the provider's DB transaction: PENDING -> PAID, opens the course, completes the plan
   * after its last month. Returns null when the order is no longer PENDING (paid elsewhere), and
   * the caller must then roll back.
   */
  async markPaid(tx: Prisma.TransactionClient, orderId: string, provider: string): Promise<SettledOrder | null> {
    const now = new Date();
    const { count } = await tx.order.updateMany({
      where: { id: orderId, status: 'PENDING' },
      data: { status: 'PAID', provider, paid_at: now },
    });
    if (count === 0) return null;

    const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: paidOrderSelect });
    const key = { user_id_course_id: { user_id: order.user_id, course_id: order.course_id } };
    if (!order.plan_id || order.installment_number === 1) {
      await tx.enrollment.upsert({
        where: key,
        create: { user_id: order.user_id, course_id: order.course_id, order_id: order.id },
        update: { order_id: order.id },
      });
    } else {
      // Later months keep the enrollment of the first one (recreated only if it went missing).
      await tx.enrollment.upsert({ where: key, create: { user_id: order.user_id, course_id: order.course_id }, update: {} });
    }

    if (order.plan_id) {
      const left = await tx.order.count({ where: { plan_id: order.plan_id, status: 'PENDING' } });
      if (left === 0) {
        await tx.installmentPlan.update({ where: { id: order.plan_id }, data: { status: 'COMPLETED', completed_at: now } });
      }
    }
    return order;
  }

  /**
   * Inside the provider's DB transaction: PAID -> REFUNDED and the course closes. Refunding any
   * month of a plan cancels the whole plan (its unpaid months too).
   */
  async markRefunded(tx: Prisma.TransactionClient, orderId: string): Promise<SettledOrder> {
    const now = new Date();
    const order = await tx.order.update({
      where: { id: orderId },
      data: { status: 'REFUNDED', cancelled_at: now },
      select: paidOrderSelect,
    });
    if (order.plan_id) {
      await tx.installmentPlan.update({ where: { id: order.plan_id }, data: { status: 'CANCELLED', cancelled_at: now } });
      await tx.order.updateMany({
        where: { plan_id: order.plan_id, status: 'PENDING' },
        data: { status: 'CANCELLED', cancelled_at: now },
      });
      await tx.enrollment.deleteMany({ where: { user_id: order.user_id, course_id: order.course_id } });
    } else {
      await tx.enrollment.deleteMany({ where: { order_id: order.id } });
    }
    return order;
  }

  /** Receipt / notification title: the course, plus "2/6" for an installment. */
  static describe(order: Pick<SettledOrder, 'course' | 'installment_number' | 'plan'>): string {
    if (order.installment_number && order.plan) {
      return `${order.course.title} (${order.installment_number}/${order.plan.months})`;
    }
    return order.course.title;
  }

  notifyPaid(order: SettledOrder): void {
    const opened = !order.plan_id || order.installment_number === 1;
    this.notifySafely(order.user_id, {
      type: 'PAYMENT_SUCCEEDED',
      title: "To'lov qabul qilindi",
      body: order.plan_id
        ? `"${order.course.title}" kursi uchun ${order.installment_number}-oy to'lovi qabul qilindi.${opened ? ' Kurs ochildi.' : ''}`
        : `"${order.course.title}" kursi uchun to'lov qabul qilindi. Kurs ochildi.`,
      data: { order_id: order.id, course_id: order.course_id, ...(order.plan_id ? { plan_id: order.plan_id } : {}) },
    });
  }

  notifyRefunded(order: SettledOrder): void {
    this.notifySafely(order.user_id, {
      type: 'PAYMENT_REFUNDED',
      title: "To'lov qaytarildi",
      body: `"${order.course.title}" kursi uchun to'lov qaytarildi. Kursga kirish yopildi.`,
      data: { order_id: order.id, course_id: order.course_id },
    });
  }

  /** Notification failures must never fail the provider's answer (the money has already moved). */
  private notifySafely(userId: string, input: Parameters<NotificationsService['notify']>[1]): void {
    this.notifications.notify([userId], input).catch((error: unknown) => {
      this.logger.error(`Payment notification failed: ${error instanceof Error ? error.message : String(error)}`);
    });
  }
}
