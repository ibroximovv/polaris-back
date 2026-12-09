import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../../../prisma/prisma.service';
import type { AuthUser } from '../../auth/auth.types';
import { CourseAccessService } from './course-access.service';
import { INSTALLMENT_CONFIG, type InstallmentConfig } from './installment.config';

const student: AuthUser = { id: 'u1', role: 'USER' };
const admin: AuthUser = { id: 'a1', role: 'ADMIN' };
const enrolledAt = new Date('2026-12-01T00:00:00.000Z');

describe('CourseAccessService', () => {
  const prisma = {
    course: { findUnique: jest.fn() },
    enrollment: { findUnique: jest.fn() },
    order: { findFirst: jest.fn() },
  };
  const config: InstallmentConfig = { graceDays: 3, lockOverdue: true, remindDays: 3 };
  let service: CourseAccessService;

  beforeEach(async () => {
    jest.resetAllMocks();
    config.lockOverdue = true;
    prisma.course.findUnique.mockResolvedValue({ price: 1500000 });
    prisma.enrollment.findUnique.mockResolvedValue(null);
    prisma.order.findFirst.mockResolvedValue(null);
    const moduleRef = await Test.createTestingModule({
      providers: [
        CourseAccessService,
        { provide: PrismaService, useValue: prisma },
        { provide: INSTALLMENT_CONFIG, useValue: config },
      ],
    }).compile();
    service = moduleRef.get(CourseAccessService);
  });

  it('opens a free course without an enrollment', async () => {
    prisma.course.findUnique.mockResolvedValue({ price: 0 });
    await expect(service.getState('u1', 'c1')).resolves.toEqual({ reason: 'free', has_access: true, enrolled_at: null });
  });

  it('closes a paid course without an enrollment', async () => {
    await expect(service.getState('u1', 'c1')).resolves.toEqual({ reason: 'not_paid', has_access: false, enrolled_at: null });
  });

  it('opens it after payment', async () => {
    prisma.enrollment.findUnique.mockResolvedValue({ created_at: enrolledAt });
    await expect(service.getState('u1', 'c1')).resolves.toEqual({ reason: 'paid', has_access: true, enrolled_at: enrolledAt });
  });

  it('closes it while an installment is overdue past the grace days', async () => {
    const now = new Date('2026-12-10T00:00:00.000Z');
    prisma.enrollment.findUnique.mockResolvedValue({ created_at: enrolledAt });
    prisma.order.findFirst.mockResolvedValue({ id: 'o2' });
    await expect(service.getState('u1', 'c1', now)).resolves.toEqual(
      expect.objectContaining({ reason: 'overdue', has_access: false }),
    );
    expect(prisma.order.findFirst.mock.calls[0][0].where).toEqual(
      expect.objectContaining({ status: 'PENDING', plan: { status: 'ACTIVE' }, due_date: { lt: new Date('2026-12-07T00:00:00.000Z') } }),
    );
  });

  it('never locks when the rule is off', async () => {
    config.lockOverdue = false;
    prisma.enrollment.findUnique.mockResolvedValue({ created_at: enrolledAt });
    prisma.order.findFirst.mockResolvedValue({ id: 'o2' });
    await expect(service.getState('u1', 'c1')).resolves.toEqual(expect.objectContaining({ reason: 'paid' }));
    expect(prisma.order.findFirst).not.toHaveBeenCalled();
  });

  it('404s for an unknown course; hasAccess answers false', async () => {
    prisma.course.findUnique.mockResolvedValue(null);
    await expect(service.getState('u1', 'c1')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.hasAccess('u1', 'c1')).resolves.toBe(false);
  });

  describe('assertCanStudy', () => {
    it('lets staff through without a query', async () => {
      await expect(service.assertCanStudy(admin, 'c1')).resolves.toBeUndefined();
      expect(prisma.course.findUnique).not.toHaveBeenCalled();
    });

    it('403s an unpaid course and an overdue plan', async () => {
      await expect(service.assertCanStudy(student, 'c1')).rejects.toThrow(ForbiddenException);
      await expect(service.assertCanStudy(student, 'c1')).rejects.toThrow('is not paid');
      prisma.enrollment.findUnique.mockResolvedValue({ created_at: enrolledAt });
      prisma.order.findFirst.mockResolvedValue({ id: 'o2' });
      await expect(service.assertCanStudy(student, 'c1')).rejects.toThrow('installment is overdue');
    });

    it('passes a paid course', async () => {
      prisma.enrollment.findUnique.mockResolvedValue({ created_at: enrolledAt });
      await expect(service.assertCanStudy(student, 'c1')).resolves.toBeUndefined();
    });
  });
});
