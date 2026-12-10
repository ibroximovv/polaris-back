import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { INSTALLMENT_CONFIG, type InstallmentConfig } from './access/installment.config';
import { addDays } from './installments.utils';

export interface PaymentRemindersReport {
  due_soon: number;
  overdue: number;
}

const reminderSelect = {
  id: true,
  user_id: true,
  course_id: true,
  plan_id: true,
  amount: true,
  due_date: true,
  installment_number: true,
  course: { select: { title: true } },
} as const;
type ReminderOrder = Prisma.OrderGetPayload<{ select: typeof reminderSelect }>;

/** Tashkent-style date for the message body: 09.12.2026. */
function formatDate(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${pad(date.getUTCDate())}.${pad(date.getUTCMonth() + 1)}.${date.getUTCFullYear()}`;
}

function formatSom(amount: number): string {
  return `${Math.round(amount).toLocaleString('ru-RU').replace(/\u00a0/g, ' ')} so'm`;
}

/**
 * Installment reminders (BE-12), run by the daily maintenance job. Each unpaid month of an active
 * plan gets at most one "due soon" and one "overdue" notification (marked on the order), so a
 * repeated run sends nothing twice.
 */
@Injectable()
export class PaymentRemindersService {
  private readonly logger = new Logger(PaymentRemindersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    @Inject(INSTALLMENT_CONFIG) private readonly config: InstallmentConfig,
  ) {}

  async run(now: Date = new Date()): Promise<PaymentRemindersReport> {
    const unpaid: Prisma.OrderWhereInput = { status: 'PENDING', plan: { status: 'ACTIVE' }, installment_number: { gt: 1 } };

    const dueSoon = await this.prisma.order.findMany({
      where: { ...unpaid, due_reminded_at: null, due_date: { gte: now, lte: addDays(now, this.config.remindDays) } },
      select: reminderSelect,
    });
    for (const order of dueSoon) {
      const sent = await this.send(order, {
        type: 'PAYMENT_DUE_SOON',
        title: "To'lov muddati yaqinlashmoqda",
        body:
          `"${order.course.title}" kursi uchun ${order.installment_number}-oy to'lovi ` +
          `(${formatSom(Number(order.amount))}) ${formatDate(order.due_date ?? now)} gacha.`,
      });
      if (sent) await this.prisma.order.update({ where: { id: order.id }, data: { due_reminded_at: now } });
    }

    const overdue = await this.prisma.order.findMany({
      where: { ...unpaid, overdue_notified_at: null, due_date: { lt: now } },
      select: reminderSelect,
    });
    for (const order of overdue) {
      const lock = this.config.lockOverdue
        ? ` ${formatDate(addDays(order.due_date ?? now, this.config.graceDays))} gacha to'lanmasa, kurs vaqtincha yopiladi.`
        : '';
      const sent = await this.send(order, {
        type: 'PAYMENT_OVERDUE',
        title: "To'lov muddati o'tdi",
        body:
          `"${order.course.title}" kursi uchun ${order.installment_number}-oy to'lovi ` +
          `(${formatSom(Number(order.amount))}) muddati ${formatDate(order.due_date ?? now)} da o'tdi.${lock}`,
      });
      if (sent) await this.prisma.order.update({ where: { id: order.id }, data: { overdue_notified_at: now } });
    }

    const report = { due_soon: dueSoon.length, overdue: overdue.length };
    if (report.due_soon + report.overdue > 0) this.logger.log(`Payment reminders: ${JSON.stringify(report)}`);
    return report;
  }

  /** A failed notification is logged, retried on the next run and does not stop the other reminders. */
  private async send(
    order: ReminderOrder,
    input: Pick<Parameters<NotificationsService['notify']>[1], 'type' | 'title' | 'body'>,
  ): Promise<boolean> {
    try {
      await this.notifications.notify([order.user_id], {
        ...input,
        data: { order_id: order.id, course_id: order.course_id, plan_id: order.plan_id ?? '' },
      });
      return true;
    } catch (error) {
      this.logger.error(`Reminder for order ${order.id} failed: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }
}
