import { Test } from '@nestjs/testing';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { INSTALLMENT_CONFIG, type InstallmentConfig } from './access/installment.config';
import { PaymentRemindersService } from './payment-reminders.service';

const now = new Date('2026-12-09T03:00:00.000Z');
const row = (overrides: object = {}) => ({
  id: 'o2',
  user_id: 'u1',
  course_id: 'c1',
  plan_id: 'p1',
  amount: 500000,
  due_date: new Date('2026-12-11T00:00:00.000Z'),
  installment_number: 2,
  course: { title: 'Gid kursi' },
  ...overrides,
});

describe('PaymentRemindersService', () => {
  const prisma = { order: { findMany: jest.fn(), update: jest.fn() } };
  const notifications = { notify: jest.fn() };
  const config: InstallmentConfig = { graceDays: 3, lockOverdue: true, remindDays: 3 };
  let service: PaymentRemindersService;

  beforeEach(async () => {
    jest.resetAllMocks();
    notifications.notify.mockResolvedValue(1);
    const moduleRef = await Test.createTestingModule({
      providers: [
        PaymentRemindersService,
        { provide: PrismaService, useValue: prisma },
        { provide: NotificationsService, useValue: notifications },
        { provide: INSTALLMENT_CONFIG, useValue: config },
      ],
    }).compile();
    service = moduleRef.get(PaymentRemindersService);
  });

  it('sends "due soon" and "overdue" once and marks the orders', async () => {
    prisma.order.findMany
      .mockResolvedValueOnce([row()])
      .mockResolvedValueOnce([row({ id: 'o3', installment_number: 3, due_date: new Date('2026-12-05T00:00:00.000Z') })]);

    await expect(service.run(now)).resolves.toEqual({ due_soon: 1, overdue: 1 });

    const [soonQuery, overdueQuery] = prisma.order.findMany.mock.calls.map(([args]) => args.where);
    expect(soonQuery).toEqual(
      expect.objectContaining({ due_reminded_at: null, due_date: { gte: now, lte: new Date('2026-12-12T03:00:00.000Z') } }),
    );
    expect(overdueQuery).toEqual(expect.objectContaining({ overdue_notified_at: null, due_date: { lt: now } }));
    expect(notifications.notify).toHaveBeenCalledWith(
      ['u1'],
      expect.objectContaining({ type: 'PAYMENT_DUE_SOON', body: expect.stringContaining("500 000 so'm") }),
    );
    expect(notifications.notify).toHaveBeenCalledWith(
      ['u1'],
      expect.objectContaining({ type: 'PAYMENT_OVERDUE', body: expect.stringContaining('08.12.2026 gacha') }),
    );
    expect(prisma.order.update).toHaveBeenCalledWith({ where: { id: 'o2' }, data: { due_reminded_at: now } });
    expect(prisma.order.update).toHaveBeenCalledWith({ where: { id: 'o3' }, data: { overdue_notified_at: now } });
  });

  it('leaves an order unmarked when the notification fails (retried next run)', async () => {
    prisma.order.findMany.mockResolvedValueOnce([row()]).mockResolvedValueOnce([]);
    notifications.notify.mockRejectedValue(new Error('down'));
    await expect(service.run(now)).resolves.toEqual({ due_soon: 1, overdue: 0 });
    expect(prisma.order.update).not.toHaveBeenCalled();
  });
});
