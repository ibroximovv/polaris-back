import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';
import { CourseAccessService } from './access/course-access.service';
import { INSTALLMENT_CONFIG, type InstallmentConfig } from './access/installment.config';
import { CLICK_CONFIG, type ClickConfig } from './click/click.config';
import { OrderPaymentService } from './order-payment.service';
import { PAYME_CONFIG, type PaymeConfig } from './payme/payme.config';
import { PaymentsService, toPlanResponse } from './payments.service';

const date = new Date('2026-12-01T00:00:00.000Z');
const student: AuthUser = { id: 'u1', role: 'USER' };
const admin: AuthUser = { id: 'a1', role: 'ADMIN' };
const COURSE_ID = '22222222-2222-4222-8222-222222222222';

const orderRow = (overrides: object = {}) => ({
  id: 'o1',
  user_id: 'u1',
  course_id: COURSE_ID,
  amount: 1500000,
  status: 'PENDING',
  provider: null,
  plan_id: null,
  installment_number: null,
  due_date: null,
  due_reminded_at: null,
  overdue_notified_at: null,
  paid_at: null,
  cancelled_at: null,
  created_at: date,
  updated_at: date,
  course: { id: COURSE_ID, title: 'Gid kursi' },
  user: { id: 'u1', full_name: 'Aziz', phone: '+998901234567' },
  ...overrides,
});

const planRow = (overrides: object = {}) => ({
  id: 'p1',
  user_id: 'u1',
  course_id: COURSE_ID,
  months: 3,
  total_amount: 1500000,
  status: 'ACTIVE',
  completed_at: null,
  cancelled_at: null,
  created_at: date,
  updated_at: date,
  course: { id: COURSE_ID, title: 'Gid kursi' },
  user: { id: 'u1', full_name: 'Aziz', phone: '+998901234567' },
  orders: [1, 2, 3].map((number) =>
    orderRow({
      id: `o${number}`,
      plan_id: 'p1',
      installment_number: number,
      amount: 500000,
      due_date: new Date(Date.UTC(2026, 11 + number - 1, 1)),
    }),
  ),
  ...overrides,
});

const decodePayme = (url: string): string => Buffer.from(url.split('/').pop() ?? '', 'base64').toString('utf-8');

describe('PaymentsService', () => {
  const prisma = {
    course: { findUnique: jest.fn() },
    user: { findUnique: jest.fn() },
    enrollment: { findUnique: jest.fn() },
    order: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    installmentPlan: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    paymeTransaction: { findFirst: jest.fn(), findMany: jest.fn(), count: jest.fn() },
    clickTransaction: { findFirst: jest.fn(), findMany: jest.fn(), count: jest.fn() },
    $transaction: jest.fn(),
  };
  const access = { getState: jest.fn(), hasAccess: jest.fn() };
  const orderPayment = { findOpenOrder: jest.fn(), payability: jest.fn() };
  const payme: PaymeConfig = {
    merchantId: 'merchant-1',
    key: 'k',
    accountField: 'order_id',
    checkoutUrl: 'https://checkout.test.paycom.uz',
    returnUrl: undefined,
    fiscal: null,
  };
  const click: ClickConfig = {
    serviceId: '111',
    merchantId: '222',
    secretKey: 'secret',
    merchantUserId: undefined,
    checkoutUrl: 'https://my.click.uz/services/pay',
    returnUrl: 'https://polarisguide.uz/payments/result',
  };
  const installments: InstallmentConfig = { graceDays: 3, lockOverdue: true, remindDays: 3 };
  let service: PaymentsService;

  beforeEach(async () => {
    jest.resetAllMocks();
    payme.merchantId = 'merchant-1';
    click.serviceId = '111';
    prisma.enrollment.findUnique.mockResolvedValue(null);
    prisma.paymeTransaction.findFirst.mockResolvedValue(null);
    prisma.clickTransaction.findFirst.mockResolvedValue(null);
    prisma.order.findMany.mockResolvedValue([]);
    prisma.installmentPlan.findMany.mockResolvedValue([]);
    prisma.$transaction.mockResolvedValue([]);
    const moduleRef = await Test.createTestingModule({
      providers: [
        PaymentsService,
        { provide: PrismaService, useValue: prisma },
        { provide: CourseAccessService, useValue: access },
        { provide: OrderPaymentService, useValue: orderPayment },
        { provide: PAYME_CONFIG, useValue: payme },
        { provide: CLICK_CONFIG, useValue: click },
        { provide: INSTALLMENT_CONFIG, useValue: installments },
      ],
    }).compile();
    service = moduleRef.get(PaymentsService);
  });

  describe('checkout', () => {
    beforeEach(() => {
      prisma.course.findUnique.mockResolvedValue({ id: COURSE_ID, price: 1500000, is_published: true, installment_months: [3, 6] });
    });

    it('creates a full order and returns the Payme link', async () => {
      prisma.order.findFirst.mockResolvedValue(null);
      prisma.order.create.mockResolvedValue(orderRow());

      const result = await service.checkout(student, { course_id: COURSE_ID, lang: 'ru' });

      expect(prisma.order.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: { user_id: 'u1', course_id: COURSE_ID, amount: 1500000 } }),
      );
      expect(result).toEqual(expect.objectContaining({ provider: 'payme', plan: null }));
      expect(result.order).toEqual(expect.objectContaining({ id: 'o1', amount: 1500000, status: 'PENDING' }));
      expect(decodePayme(result.checkout_url)).toBe('m=merchant-1;ac.order_id=o1;a=150000000;l=ru');
    });

    it('builds a Click link when asked', async () => {
      prisma.order.findFirst.mockResolvedValue(orderRow());
      const result = await service.checkout(student, { course_id: COURSE_ID, provider: 'click' });
      const url = new URL(result.checkout_url);
      expect(url.origin + url.pathname).toBe('https://my.click.uz/services/pay');
      expect(Object.fromEntries(url.searchParams)).toEqual({
        service_id: '111',
        merchant_id: '222',
        amount: '1500000',
        transaction_param: 'o1',
        return_url: 'https://polarisguide.uz/payments/result?order_id=o1',
      });
    });

    it('reuses the pending order when the price did not change', async () => {
      prisma.order.findFirst.mockResolvedValue(orderRow());
      await service.checkout(student, { course_id: COURSE_ID });
      expect(prisma.order.create).not.toHaveBeenCalled();
    });

    it('closes a pending order with an old price and opens a new one', async () => {
      prisma.order.findFirst.mockResolvedValue(orderRow({ id: 'old', amount: 1000000 }));
      prisma.order.findMany.mockResolvedValue([{ id: 'old' }]);
      prisma.order.create.mockResolvedValue(orderRow());
      await service.checkout(student, { course_id: COURSE_ID });
      expect(prisma.order.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['old'] } },
        data: expect.objectContaining({ status: 'CANCELLED' }),
      });
      expect(prisma.order.create).toHaveBeenCalled();
    });

    it('refuses to replace an order a payment system is paying right now', async () => {
      prisma.order.findFirst.mockResolvedValue(orderRow({ id: 'old', amount: 1000000 }));
      prisma.order.findMany.mockResolvedValue([{ id: 'old' }]);
      prisma.clickTransaction.findFirst.mockResolvedValue({ id: 1 });
      await expect(service.checkout(student, { course_id: COURSE_ID })).rejects.toBeInstanceOf(ConflictException);
    });

    it('opens an installment plan with monthly orders and pays its first month', async () => {
      prisma.installmentPlan.findFirst.mockResolvedValue(null);
      prisma.installmentPlan.create.mockResolvedValue(planRow());

      const result = await service.checkout(student, { course_id: COURSE_ID, months: 3 });

      const { data } = prisma.installmentPlan.create.mock.calls[0][0];
      expect(data).toEqual(expect.objectContaining({ user_id: 'u1', course_id: COURSE_ID, months: 3, total_amount: 1500000 }));
      expect(data.orders.create.map((order: { amount: number; installment_number: number }) => [order.installment_number, order.amount])).toEqual([
        [1, 500000],
        [2, 500000],
        [3, 500000],
      ]);
      expect(result.order.id).toBe('o1');
      expect(result.plan?.months).toBe(3);
      expect(decodePayme(result.checkout_url)).toContain('ac.order_id=o1;a=50000000;');
    });

    it('reuses an unpaid plan with the same months', async () => {
      prisma.installmentPlan.findFirst.mockResolvedValue(planRow());
      await service.checkout(student, { course_id: COURSE_ID, months: 3 });
      expect(prisma.installmentPlan.create).not.toHaveBeenCalled();
    });

    it('rejects a month count the course does not offer', async () => {
      await expect(service.checkout(student, { course_id: COURSE_ID, months: 4 })).rejects.toThrow('Allowed: 3, 6');
    });

    it('rejects an already paid course and points to the next month of a running plan', async () => {
      prisma.enrollment.findUnique.mockResolvedValue({ id: 'e1' });
      await expect(service.checkout(student, { course_id: COURSE_ID })).rejects.toThrow('already paid');
      prisma.installmentPlan.findFirst.mockResolvedValue({ id: 'p1' });
      await expect(service.checkout(student, { course_id: COURSE_ID })).rejects.toThrow('installments');
    });

    it('rejects a free course and a hidden one', async () => {
      prisma.course.findUnique.mockResolvedValue({ id: COURSE_ID, price: 0, is_published: true, installment_months: [] });
      await expect(service.checkout(student, { course_id: COURSE_ID })).rejects.toBeInstanceOf(BadRequestException);
      prisma.course.findUnique.mockResolvedValue({ id: COURSE_ID, price: 100, is_published: false, installment_months: [] });
      await expect(service.checkout(student, { course_id: COURSE_ID })).rejects.toBeInstanceOf(NotFoundException);
    });

    it('fails clearly when the payment system is not configured', async () => {
      payme.merchantId = undefined;
      await expect(service.checkout(student, { course_id: COURSE_ID })).rejects.toThrow('payme is not configured');
      click.serviceId = undefined;
      await expect(service.checkout(student, { course_id: COURSE_ID, provider: 'click' })).rejects.toThrow('click is not configured');
    });
  });

  describe('payOrder', () => {
    it('returns the link for the next month of a plan', async () => {
      prisma.order.findUnique.mockResolvedValue(orderRow({ id: 'o2', plan_id: 'p1', installment_number: 2, amount: 500000 }));
      orderPayment.findOpenOrder.mockResolvedValue({ id: 'o2' });
      orderPayment.payability.mockResolvedValue('ok');
      prisma.installmentPlan.findUnique.mockResolvedValue(planRow());

      const result = await service.payOrder(student, 'o2', {});
      expect(decodePayme(result.checkout_url)).toBe('m=merchant-1;ac.order_id=o2;a=50000000;l=uz');
      expect(result.plan?.id).toBe('p1');
    });

    it('refuses a month whose earlier month is unpaid, and a paid course', async () => {
      prisma.order.findUnique.mockResolvedValue(orderRow({ id: 'o3', plan_id: 'p1', installment_number: 3 }));
      orderPayment.findOpenOrder.mockResolvedValue({ id: 'o3' });
      orderPayment.payability.mockResolvedValue('blocked');
      await expect(service.payOrder(student, 'o3', {})).rejects.toBeInstanceOf(BadRequestException);
      orderPayment.payability.mockResolvedValue('paid');
      await expect(service.payOrder(student, 'o3', {})).rejects.toBeInstanceOf(ConflictException);
    });

    it('hides a foreign order and refuses a paid one', async () => {
      prisma.order.findUnique.mockResolvedValue(orderRow({ user_id: 'other' }));
      await expect(service.payOrder(student, 'o1', {})).rejects.toBeInstanceOf(NotFoundException);
      prisma.order.findUnique.mockResolvedValue(orderRow({ status: 'PAID' }));
      await expect(service.payOrder(student, 'o1', {})).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('createForPayme', () => {
    beforeEach(() => {
      prisma.course.findUnique.mockResolvedValue({ id: COURSE_ID, price: 1500000 });
      prisma.user.findUnique.mockResolvedValue({ id: 'a1' });
      prisma.order.findFirst.mockResolvedValue(null);
      prisma.order.create.mockResolvedValue(orderRow({ user_id: 'a1' }));
      prisma.order.findUniqueOrThrow.mockResolvedValue(orderRow({ user_id: 'a1' }));
    });

    it('opens an order for the admin and returns what Payme needs', async () => {
      const result = await service.createForPayme(admin, { course_id: COURSE_ID });

      expect(prisma.order.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: { user_id: 'a1', course_id: COURSE_ID, amount: 1500000 } }),
      );
      expect(result.payme).toEqual({ account: { order_id: 'o1' }, amount: 150000000 });
      expect(result.order).toHaveProperty('user');
      expect(decodePayme(result.checkout_url)).toBe('m=merchant-1;ac.order_id=o1;a=150000000;l=uz');
    });

    it('opens the order for another user when given', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'u1' });
      await service.createForPayme(admin, { course_id: COURSE_ID, user_id: 'u1' });
      expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { id: 'u1' }, select: { id: true } });
      expect(prisma.order.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ user_id: 'u1' }) }));
    });

    it('rejects a missing course or user', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      await expect(service.createForPayme(admin, { course_id: COURSE_ID })).rejects.toBeInstanceOf(NotFoundException);
      prisma.course.findUnique.mockResolvedValue(null);
      await expect(service.createForPayme(admin, { course_id: COURSE_ID })).rejects.toBeInstanceOf(NotFoundException);
    });

    it('rejects a free course and a course the user already has', async () => {
      prisma.course.findUnique.mockResolvedValueOnce({ id: COURSE_ID, price: 0 });
      await expect(service.createForPayme(admin, { course_id: COURSE_ID })).rejects.toBeInstanceOf(BadRequestException);
      prisma.enrollment.findUnique.mockResolvedValue({ id: 'e1' });
      await expect(service.createForPayme(admin, { course_id: COURSE_ID })).rejects.toBeInstanceOf(ConflictException);
    });

    it('fails clearly when Payme is not configured', async () => {
      payme.merchantId = undefined;
      await expect(service.createForPayme(admin, { course_id: COURSE_ID })).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('listMine / listMyPlans', () => {
    it('returns only the student orders with pagination', async () => {
      prisma.order.findMany.mockResolvedValue([orderRow()]);
      prisma.order.count.mockResolvedValue(1);
      const result = await service.listMine('u1', { page: 1, limit: 20, sort_order: 'desc' });
      expect(prisma.order.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { user_id: 'u1' } }));
      expect(result.meta.total).toBe(1);
      expect(result.data[0]).not.toHaveProperty('user');
    });

    it('returns the plans with their months', async () => {
      prisma.installmentPlan.findMany.mockResolvedValue([planRow()]);
      const [plan] = await service.listMyPlans('u1');
      expect(prisma.installmentPlan.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { user_id: 'u1', status: { in: ['ACTIVE', 'COMPLETED'] } } }),
      );
      expect(plan.installments).toHaveLength(3);
      expect(plan.next_installment?.id).toBe('o1');
    });
  });

  describe('getOne / getPlan', () => {
    it('returns the owner order and includes the buyer for staff', async () => {
      prisma.order.findUnique.mockResolvedValue(orderRow());
      await expect(service.getOne(student, 'o1')).resolves.not.toHaveProperty('user');
      await expect(service.getOne(admin, 'o1')).resolves.toHaveProperty('user');
    });

    it('hides a foreign order or plan', async () => {
      prisma.order.findUnique.mockResolvedValue(orderRow({ user_id: 'other' }));
      await expect(service.getOne(student, 'o1')).rejects.toBeInstanceOf(NotFoundException);
      prisma.installmentPlan.findUnique.mockResolvedValue(planRow({ user_id: 'other' }));
      await expect(service.getPlan(student, 'p1')).rejects.toBeInstanceOf(NotFoundException);
    });

    it('returns a plan with the buyer for staff', async () => {
      prisma.installmentPlan.findUnique.mockResolvedValue(planRow());
      await expect(service.getPlan(student, 'p1')).resolves.not.toHaveProperty('user');
      await expect(service.getPlan(admin, 'p1')).resolves.toHaveProperty('user');
    });
  });

  describe('cancel', () => {
    it('cancels a pending full order', async () => {
      prisma.order.findUnique.mockResolvedValue(orderRow());
      prisma.order.findUniqueOrThrow.mockResolvedValue(orderRow({ status: 'CANCELLED', cancelled_at: date }));
      await expect(service.cancel('u1', 'o1')).resolves.toEqual(expect.objectContaining({ status: 'CANCELLED' }));
      expect(prisma.order.update).toHaveBeenCalledWith({ where: { id: 'o1' }, data: expect.objectContaining({ status: 'CANCELLED' }) });
    });

    it('cancels the whole plan before its first payment', async () => {
      prisma.order.findUnique.mockResolvedValue(orderRow({ plan_id: 'p1', installment_number: 1 }));
      prisma.order.count.mockResolvedValue(0);
      prisma.order.findMany.mockResolvedValue([{ id: 'o1' }, { id: 'o2' }]);
      prisma.order.findUniqueOrThrow.mockResolvedValue(orderRow({ status: 'CANCELLED' }));
      await service.cancel('u1', 'o1');
      expect(prisma.$transaction).toHaveBeenCalled();
      expect(prisma.installmentPlan.update).toHaveBeenCalledWith({
        where: { id: 'p1' },
        data: expect.objectContaining({ status: 'CANCELLED' }),
      });
    });

    it('refuses a plan that already has a paid month', async () => {
      prisma.order.findUnique.mockResolvedValue(orderRow({ plan_id: 'p1', installment_number: 2 }));
      prisma.order.count.mockResolvedValue(1);
      await expect(service.cancel('u1', 'o2')).rejects.toThrow('has paid months');
    });

    it('rejects a paid order and a foreign one', async () => {
      prisma.order.findUnique.mockResolvedValue(orderRow({ status: 'PAID' }));
      await expect(service.cancel('u1', 'o1')).rejects.toBeInstanceOf(BadRequestException);
      prisma.order.findUnique.mockResolvedValue(orderRow({ user_id: 'other' }));
      await expect(service.cancel('u1', 'o1')).rejects.toBeInstanceOf(NotFoundException);
    });

    it('rejects while a Payme transaction is open', async () => {
      prisma.order.findUnique.mockResolvedValue(orderRow());
      prisma.paymeTransaction.findFirst.mockResolvedValue({ create_time: BigInt(Date.now()) });
      await expect(service.cancel('u1', 'o1')).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('getCourseAccess', () => {
    beforeEach(() => {
      prisma.course.findUnique.mockResolvedValue({ id: COURSE_ID, price: 1500000, is_published: true, installment_months: [3] });
    });

    it('reports no access, the pending order and the installment options for an unpaid course', async () => {
      access.getState.mockResolvedValue({ reason: 'not_paid', has_access: false, enrolled_at: null });
      prisma.order.findFirst.mockResolvedValue(orderRow());
      prisma.installmentPlan.findFirst.mockResolvedValue(null);
      const result = await service.getCourseAccess(student, COURSE_ID);
      expect(result).toEqual(
        expect.objectContaining({ has_access: false, reason: 'not_paid', price: 1500000, plan: null }),
      );
      expect(result.pending_order?.id).toBe('o1');
      expect(result.installment_options).toEqual([{ months: 3, first_amount: 500000, monthly_amount: 500000, total: 1500000 }]);
    });

    it('reports a locked plan with an overdue month', async () => {
      access.getState.mockResolvedValue({ reason: 'overdue', has_access: false, enrolled_at: date });
      prisma.order.findFirst.mockResolvedValue(null);
      const old = new Date(Date.now() - 10 * 24 * 3600 * 1000);
      prisma.installmentPlan.findFirst.mockResolvedValue(
        planRow({
          orders: [
            orderRow({ id: 'o1', plan_id: 'p1', installment_number: 1, status: 'PAID', amount: 500000, due_date: old }),
            orderRow({ id: 'o2', plan_id: 'p1', installment_number: 2, amount: 500000, due_date: old }),
          ],
        }),
      );
      const result = await service.getCourseAccess(student, COURSE_ID);
      expect(result.reason).toBe('overdue');
      expect(result.plan).toEqual(
        expect.objectContaining({ paid_amount: 500000, is_overdue: true, access_locked: true }),
      );
      expect(result.plan?.next_installment?.id).toBe('o2');
    });

    it('lets staff in and hides a missing course', async () => {
      access.getState.mockResolvedValue({ reason: 'not_paid', has_access: false, enrolled_at: null });
      await expect(service.getCourseAccess(admin, COURSE_ID)).resolves.toEqual(
        expect.objectContaining({ has_access: true, reason: 'staff' }),
      );
      prisma.course.findUnique.mockResolvedValue(null);
      await expect(service.getCourseAccess(student, COURSE_ID)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('hasAccess', () => {
    it('delegates to the course access rules', async () => {
      access.hasAccess.mockResolvedValue(true);
      await expect(service.hasAccess('u1', COURSE_ID)).resolves.toBe(true);
      expect(access.hasAccess).toHaveBeenCalledWith('u1', COURSE_ID);
    });
  });

  describe('findAll / findPlans', () => {
    it('filters and searches orders with the buyer', async () => {
      prisma.order.findMany.mockResolvedValue([orderRow()]);
      prisma.order.count.mockResolvedValue(1);
      const result = await service.findAll({ page: 1, limit: 20, sort_order: 'desc', status: 'PAID', search: 'aziz' });
      expect(prisma.order.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ status: 'PAID', user: expect.any(Object) }),
          orderBy: { created_at: 'desc' },
        }),
      );
      expect(result.data[0].user.full_name).toBe('Aziz');
    });

    it('lists overdue installments (debts)', async () => {
      prisma.order.count.mockResolvedValue(0);
      await service.findAll({ page: 1, limit: 20, sort_order: 'desc', overdue: true });
      expect(prisma.order.findMany.mock.calls[0][0].where).toEqual(
        expect.objectContaining({ status: 'PENDING', due_date: { lt: expect.any(Date) }, plan: { status: 'ACTIVE' } }),
      );
    });

    it('rejects an unknown sort field', async () => {
      await expect(service.findAll({ page: 1, limit: 20, sort_order: 'desc', sort_by: 'secret' })).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('lists debtors among the plans', async () => {
      prisma.installmentPlan.findMany.mockResolvedValue([planRow()]);
      prisma.installmentPlan.count.mockResolvedValue(1);
      const result = await service.findPlans({ page: 1, limit: 20, sort_order: 'desc', overdue: true });
      expect(prisma.installmentPlan.findMany.mock.calls[0][0].where).toEqual(
        expect.objectContaining({ status: 'ACTIVE', orders: { some: expect.objectContaining({ status: 'PENDING' }) } }),
      );
      expect(result.data[0].user.full_name).toBe('Aziz');
    });
  });

  describe('transaction journals', () => {
    it('maps the Payme journal with ISO times', async () => {
      prisma.paymeTransaction.findMany.mockResolvedValue([
        {
          id: 't1',
          transaction_id: 'payme-1',
          order_id: 'o1',
          amount: 1500000,
          state: 'PERFORMED',
          time: BigInt(0),
          create_time: BigInt(date.getTime()),
          perform_time: BigInt(date.getTime()),
          cancel_time: null,
          reason: null,
        },
      ]);
      prisma.paymeTransaction.count.mockResolvedValue(1);
      const result = await service.findTransactions({ page: 1, limit: 20, sort_order: 'desc', state: 'PERFORMED' });
      expect(result.data[0]).toEqual(
        expect.objectContaining({ create_time: date.toISOString(), perform_time: date.toISOString(), cancel_time: null }),
      );
    });

    it('maps the Click journal and searches by click_trans_id', async () => {
      prisma.clickTransaction.findMany.mockResolvedValue([
        {
          id: 7,
          click_trans_id: BigInt(123),
          click_paydoc_id: BigInt(456),
          order_id: 'o1',
          amount: 1500000,
          state: 'COMPLETED',
          error: 0,
          sign_time: '2026-12-01 10:00:00',
          created_at: date,
          completed_at: date,
          cancelled_at: null,
          updated_at: date,
        },
      ]);
      prisma.clickTransaction.count.mockResolvedValue(1);
      const result = await service.findClickTransactions({ page: 1, limit: 20, sort_order: 'desc', search: '123' });
      expect(prisma.clickTransaction.findMany.mock.calls[0][0].where).toEqual({ click_trans_id: BigInt(123) });
      expect(result.data[0]).toEqual(expect.objectContaining({ id: 7, click_trans_id: '123', state: 'COMPLETED' }));
      await expect(
        service.findClickTransactions({ page: 1, limit: 20, sort_order: 'desc', search: 'abc' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('toPlanResponse', () => {
    it('does not lock access when the rule is off or the grace days are not over', () => {
      const yesterday = new Date(Date.now() - 24 * 3600 * 1000);
      const row = planRow({ orders: [orderRow({ plan_id: 'p1', installment_number: 1, due_date: yesterday })] });
      expect(toPlanResponse(row as never, installments)).toEqual(expect.objectContaining({ is_overdue: true, access_locked: false }));
      const longAgo = new Date(Date.now() - 30 * 24 * 3600 * 1000);
      const late = planRow({ orders: [orderRow({ plan_id: 'p1', installment_number: 1, due_date: longAgo })] });
      expect(toPlanResponse(late as never, { ...installments, lockOverdue: false }).access_locked).toBe(false);
      expect(toPlanResponse(late as never, installments).access_locked).toBe(true);
    });
  });
});
