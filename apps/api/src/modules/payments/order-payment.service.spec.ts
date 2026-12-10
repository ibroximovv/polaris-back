import { Test } from '@nestjs/testing';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { OrderPaymentService, type PayableOrder } from './order-payment.service';

const order = (overrides: Partial<PayableOrder> = {}): PayableOrder =>
  ({
    id: 'o1',
    user_id: 'u1',
    course_id: 'c1',
    amount: 500000,
    status: 'PENDING',
    plan_id: null,
    installment_number: null,
    course: { title: 'Gid kursi' },
    plan: null,
    ...overrides,
  }) as PayableOrder;

const settled = (overrides: object = {}) => ({
  id: 'o1',
  user_id: 'u1',
  course_id: 'c1',
  plan_id: null,
  installment_number: null,
  course: { title: 'Gid kursi' },
  plan: null,
  ...overrides,
});

describe('OrderPaymentService', () => {
  const prisma = {
    order: { findUnique: jest.fn(), findUniqueOrThrow: jest.fn(), count: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    enrollment: { findUnique: jest.fn(), upsert: jest.fn(), deleteMany: jest.fn() },
    installmentPlan: { update: jest.fn() },
  };
  const notifications = { notify: jest.fn() };
  let service: OrderPaymentService;

  beforeEach(async () => {
    jest.resetAllMocks();
    prisma.enrollment.findUnique.mockResolvedValue(null);
    notifications.notify.mockResolvedValue(1);
    const moduleRef = await Test.createTestingModule({
      providers: [
        OrderPaymentService,
        { provide: PrismaService, useValue: prisma },
        { provide: NotificationsService, useValue: notifications },
      ],
    }).compile();
    service = moduleRef.get(OrderPaymentService);
  });

  describe('findOpenOrder', () => {
    it('returns a pending or paid order and hides closed ones', async () => {
      prisma.order.findUnique.mockResolvedValue(order());
      await expect(service.findOpenOrder('o1')).resolves.toEqual(expect.objectContaining({ id: 'o1' }));
      prisma.order.findUnique.mockResolvedValue(order({ status: 'CANCELLED' }));
      await expect(service.findOpenOrder('o1')).resolves.toBeNull();
      prisma.order.findUnique.mockResolvedValue(null);
      await expect(service.findOpenOrder('o1')).resolves.toBeNull();
    });
  });

  describe('payability', () => {
    it('full order: ok, or paid once the student has the course', async () => {
      await expect(service.payability(order())).resolves.toBe('ok');
      prisma.enrollment.findUnique.mockResolvedValue({ id: 'e1' });
      await expect(service.payability(order())).resolves.toBe('paid');
      await expect(service.payability(order({ status: 'PAID' }))).resolves.toBe('paid');
    });

    it('installments are paid in order, only in an active plan', async () => {
      const plan = { status: 'ACTIVE' as const, months: 3 };
      await expect(service.payability(order({ plan_id: 'p1', installment_number: 1, plan }))).resolves.toBe('ok');

      prisma.enrollment.findUnique.mockResolvedValue({ id: 'e1' });
      prisma.order.count.mockResolvedValue(1);
      await expect(service.payability(order({ plan_id: 'p1', installment_number: 3, plan }))).resolves.toBe('blocked');
      prisma.order.count.mockResolvedValue(0);
      await expect(service.payability(order({ plan_id: 'p1', installment_number: 2, plan }))).resolves.toBe('ok');

      await expect(
        service.payability(order({ plan_id: 'p1', installment_number: 2, plan: { status: 'CANCELLED', months: 3 } })),
      ).resolves.toBe('blocked');
    });
  });

  describe('markPaid', () => {
    it('pays a full order and enrolls the student', async () => {
      prisma.order.updateMany.mockResolvedValue({ count: 1 });
      prisma.order.findUniqueOrThrow.mockResolvedValue(settled());
      await expect(service.markPaid(prisma as never, 'o1', 'payme')).resolves.toEqual(expect.objectContaining({ id: 'o1' }));
      expect(prisma.order.updateMany).toHaveBeenCalledWith({
        where: { id: 'o1', status: 'PENDING' },
        data: expect.objectContaining({ status: 'PAID', provider: 'payme' }),
      });
      expect(prisma.enrollment.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ create: { user_id: 'u1', course_id: 'c1', order_id: 'o1' } }),
      );
      expect(prisma.installmentPlan.update).not.toHaveBeenCalled();
    });

    it('completes the plan after its last month', async () => {
      prisma.order.updateMany.mockResolvedValue({ count: 1 });
      prisma.order.findUniqueOrThrow.mockResolvedValue(settled({ id: 'o3', plan_id: 'p1', installment_number: 3, plan: { months: 3 } }));
      prisma.order.count.mockResolvedValue(0);
      await service.markPaid(prisma as never, 'o3', 'click');
      expect(prisma.enrollment.upsert).toHaveBeenCalledWith(expect.objectContaining({ update: {} }));
      expect(prisma.installmentPlan.update).toHaveBeenCalledWith({
        where: { id: 'p1' },
        data: expect.objectContaining({ status: 'COMPLETED' }),
      });
    });

    it('returns null when the order is no longer pending', async () => {
      prisma.order.updateMany.mockResolvedValue({ count: 0 });
      await expect(service.markPaid(prisma as never, 'o1', 'payme')).resolves.toBeNull();
      expect(prisma.enrollment.upsert).not.toHaveBeenCalled();
    });
  });

  describe('markRefunded', () => {
    it('refunds a full order and removes its enrollment', async () => {
      prisma.order.update.mockResolvedValue(settled());
      await service.markRefunded(prisma as never, 'o1');
      expect(prisma.order.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'REFUNDED' }) }));
      expect(prisma.enrollment.deleteMany).toHaveBeenCalledWith({ where: { order_id: 'o1' } });
    });

    it('refunding a month cancels the plan, its unpaid months and the access', async () => {
      prisma.order.update.mockResolvedValue(settled({ id: 'o2', plan_id: 'p1', installment_number: 2, plan: { months: 3 } }));
      await service.markRefunded(prisma as never, 'o2');
      expect(prisma.installmentPlan.update).toHaveBeenCalledWith({ where: { id: 'p1' }, data: expect.objectContaining({ status: 'CANCELLED' }) });
      expect(prisma.order.updateMany).toHaveBeenCalledWith({
        where: { plan_id: 'p1', status: 'PENDING' },
        data: expect.objectContaining({ status: 'CANCELLED' }),
      });
      expect(prisma.enrollment.deleteMany).toHaveBeenCalledWith({ where: { user_id: 'u1', course_id: 'c1' } });
    });
  });

  describe('notifications', () => {
    it('describes the month and never throws', async () => {
      expect(OrderPaymentService.describe({ course: { title: 'Kurs' }, installment_number: 2, plan: { months: 6 } })).toBe('Kurs (2/6)');
      expect(OrderPaymentService.describe({ course: { title: 'Kurs' }, installment_number: null, plan: null })).toBe('Kurs');

      notifications.notify.mockRejectedValue(new Error('down'));
      expect(() => service.notifyPaid(settled({ plan_id: 'p1', installment_number: 2, plan: { months: 3 } }) as never)).not.toThrow();
      expect(() => service.notifyRefunded(settled() as never)).not.toThrow();
      await new Promise((resolve) => setImmediate(resolve));
      expect(notifications.notify).toHaveBeenCalledWith(
        ['u1'],
        expect.objectContaining({ type: 'PAYMENT_SUCCEEDED', body: expect.stringContaining('2-oy') }),
      );
      expect(notifications.notify).toHaveBeenCalledWith(['u1'], expect.objectContaining({ type: 'PAYMENT_REFUNDED' }));
    });
  });
});
