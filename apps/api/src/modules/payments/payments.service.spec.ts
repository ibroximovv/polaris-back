import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';
import { PAYME_CONFIG, type PaymeConfig } from './payme/payme.config';
import { PaymentsService } from './payments.service';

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
  paid_at: null,
  cancelled_at: null,
  created_at: date,
  updated_at: date,
  course: { id: COURSE_ID, title: 'Gid kursi' },
  user: { id: 'u1', full_name: 'Aziz', phone: '+998901234567' },
  ...overrides,
});

const decodeLink = (url: string): string => Buffer.from(url.split('/').pop() ?? '', 'base64').toString('utf-8');

describe('PaymentsService', () => {
  const prisma = {
    course: { findUnique: jest.fn() },
    enrollment: { findUnique: jest.fn() },
    order: { findFirst: jest.fn(), findUnique: jest.fn(), findMany: jest.fn(), count: jest.fn(), create: jest.fn(), update: jest.fn() },
    paymeTransaction: { findFirst: jest.fn(), findMany: jest.fn(), count: jest.fn() },
  };
  const config: PaymeConfig = {
    merchantId: 'merchant-1',
    key: 'k',
    accountField: 'order_id',
    checkoutUrl: 'https://test.paycom.uz',
    returnUrl: undefined,
    fiscal: null,
  };
  let service: PaymentsService;

  beforeEach(async () => {
    jest.resetAllMocks();
    config.merchantId = 'merchant-1';
    prisma.enrollment.findUnique.mockResolvedValue(null);
    prisma.paymeTransaction.findFirst.mockResolvedValue(null);
    const moduleRef = await Test.createTestingModule({
      providers: [PaymentsService, { provide: PrismaService, useValue: prisma }, { provide: PAYME_CONFIG, useValue: config }],
    }).compile();
    service = moduleRef.get(PaymentsService);
  });

  describe('checkout', () => {
    beforeEach(() => {
      prisma.course.findUnique.mockResolvedValue({ id: COURSE_ID, price: 1500000, is_published: true });
    });

    it('creates an order and returns the Payme link', async () => {
      prisma.order.findFirst.mockResolvedValue(null);
      prisma.order.create.mockResolvedValue(orderRow());

      const result = await service.checkout(student, { course_id: COURSE_ID, lang: 'ru' });

      expect(prisma.order.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: { user_id: 'u1', course_id: COURSE_ID, amount: 1500000 } }),
      );
      expect(result.order).toEqual(expect.objectContaining({ id: 'o1', amount: 1500000, status: 'PENDING' }));
      expect(decodeLink(result.checkout_url)).toBe('m=merchant-1;ac.order_id=o1;a=150000000;l=ru');
    });

    it('reuses the pending order when the price did not change', async () => {
      prisma.order.findFirst.mockResolvedValue(orderRow());
      await service.checkout(student, { course_id: COURSE_ID });
      expect(prisma.order.create).not.toHaveBeenCalled();
    });

    it('replaces a pending order with an old price', async () => {
      prisma.order.findFirst.mockResolvedValue(orderRow({ id: 'old', amount: 1000000 }));
      prisma.order.create.mockResolvedValue(orderRow());
      await service.checkout(student, { course_id: COURSE_ID });
      expect(prisma.order.update).toHaveBeenCalledWith({
        where: { id: 'old' },
        data: expect.objectContaining({ status: 'CANCELLED' }),
      });
      expect(prisma.order.create).toHaveBeenCalled();
    });

    it('refuses to replace an order Payme is paying right now', async () => {
      prisma.order.findFirst.mockResolvedValue(orderRow({ id: 'old', amount: 1000000 }));
      prisma.paymeTransaction.findFirst.mockResolvedValue({ create_time: BigInt(Date.now()) });
      await expect(service.checkout(student, { course_id: COURSE_ID })).rejects.toBeInstanceOf(ConflictException);
    });

    it('rejects an already paid course', async () => {
      prisma.enrollment.findUnique.mockResolvedValue({ id: 'e1' });
      await expect(service.checkout(student, { course_id: COURSE_ID })).rejects.toBeInstanceOf(ConflictException);
    });

    it('rejects a free course', async () => {
      prisma.course.findUnique.mockResolvedValue({ id: COURSE_ID, price: 0, is_published: true });
      await expect(service.checkout(student, { course_id: COURSE_ID })).rejects.toBeInstanceOf(BadRequestException);
    });

    it('hides an unpublished or missing course', async () => {
      prisma.course.findUnique.mockResolvedValue({ id: COURSE_ID, price: 100, is_published: false });
      await expect(service.checkout(student, { course_id: COURSE_ID })).rejects.toBeInstanceOf(NotFoundException);
    });

    it('fails clearly when Payme is not configured', async () => {
      config.merchantId = undefined;
      await expect(service.checkout(student, { course_id: COURSE_ID })).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('listMine', () => {
    it('returns only the student orders with pagination', async () => {
      prisma.order.findMany.mockResolvedValue([orderRow()]);
      prisma.order.count.mockResolvedValue(1);
      const result = await service.listMine('u1', { page: 1, limit: 20, sort_order: 'desc' });
      expect(prisma.order.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { user_id: 'u1' } }));
      expect(result.meta.total).toBe(1);
      expect(result.data[0]).not.toHaveProperty('user');
    });
  });

  describe('getOne', () => {
    it('returns the owner order and includes the buyer for staff', async () => {
      prisma.order.findUnique.mockResolvedValue(orderRow());
      await expect(service.getOne(student, 'o1')).resolves.not.toHaveProperty('user');
      await expect(service.getOne(admin, 'o1')).resolves.toHaveProperty('user');
    });

    it('hides a foreign order', async () => {
      prisma.order.findUnique.mockResolvedValue(orderRow({ user_id: 'other' }));
      await expect(service.getOne(student, 'o1')).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('cancel', () => {
    it('cancels a pending order', async () => {
      prisma.order.findUnique.mockResolvedValue(orderRow());
      prisma.order.update.mockResolvedValue(orderRow({ status: 'CANCELLED', cancelled_at: date }));
      await expect(service.cancel('u1', 'o1')).resolves.toEqual(expect.objectContaining({ status: 'CANCELLED' }));
    });

    it('rejects a paid order', async () => {
      prisma.order.findUnique.mockResolvedValue(orderRow({ status: 'PAID' }));
      await expect(service.cancel('u1', 'o1')).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects while a Payme transaction is open', async () => {
      prisma.order.findUnique.mockResolvedValue(orderRow());
      prisma.paymeTransaction.findFirst.mockResolvedValue({ create_time: BigInt(Date.now()) });
      await expect(service.cancel('u1', 'o1')).rejects.toBeInstanceOf(ConflictException);
    });

    it('hides a foreign order', async () => {
      prisma.order.findUnique.mockResolvedValue(orderRow({ user_id: 'other' }));
      await expect(service.cancel('u1', 'o1')).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('getCourseAccess', () => {
    it('reports no access and the pending order for an unpaid course', async () => {
      prisma.course.findUnique.mockResolvedValue({ id: COURSE_ID, price: 1500000, is_published: true });
      prisma.order.findFirst.mockResolvedValue(orderRow());
      const result = await service.getCourseAccess(student, COURSE_ID);
      expect(result).toEqual(expect.objectContaining({ has_access: false, enrolled_at: null, price: 1500000 }));
      expect(result.pending_order?.id).toBe('o1');
    });

    it('reports access after payment', async () => {
      prisma.course.findUnique.mockResolvedValue({ id: COURSE_ID, price: 1500000, is_published: true });
      prisma.enrollment.findUnique.mockResolvedValue({ created_at: date });
      prisma.order.findFirst.mockResolvedValue(null);
      await expect(service.getCourseAccess(student, COURSE_ID)).resolves.toEqual(
        expect.objectContaining({ has_access: true, enrolled_at: date.toISOString(), pending_order: null }),
      );
    });

    it('hides a missing course', async () => {
      prisma.course.findUnique.mockResolvedValue(null);
      await expect(service.getCourseAccess(student, COURSE_ID)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('hasAccess', () => {
    it('is true for a free course and for an enrolled student', async () => {
      prisma.course.findUnique.mockResolvedValue({ price: 0 });
      await expect(service.hasAccess('u1', COURSE_ID)).resolves.toBe(true);
      prisma.course.findUnique.mockResolvedValue({ price: 100 });
      prisma.enrollment.findUnique.mockResolvedValue({ id: 'e1' });
      await expect(service.hasAccess('u1', COURSE_ID)).resolves.toBe(true);
    });

    it('is false for an unpaid or missing course', async () => {
      prisma.course.findUnique.mockResolvedValue({ price: 100 });
      await expect(service.hasAccess('u1', COURSE_ID)).resolves.toBe(false);
      prisma.course.findUnique.mockResolvedValue(null);
      await expect(service.hasAccess('u1', COURSE_ID)).resolves.toBe(false);
    });
  });

  describe('findAll', () => {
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

    it('rejects an unknown sort field', async () => {
      await expect(service.findAll({ page: 1, limit: 20, sort_order: 'desc', sort_by: 'secret' })).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });

  describe('findTransactions', () => {
    it('maps the journal with ISO times', async () => {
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
  });
});
