import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ProgressStatsService } from '../progress/progress-stats.service';
import { ProgressService } from '../progress/progress.service';
import { CertificatesService } from './certificates.service';

const date = new Date('2026-01-01T00:00:00.000Z');
const course = { id: 'c1', title: 'Guide', test_weight: 70, certificate_min_score: 60 };
const certRow = (overrides: object = {}) => ({
  id: 'cert1',
  user_id: 'u1',
  course_id: 'c1',
  status: 'ELIGIBLE' as const,
  final_score: 80,
  test_score: 80,
  assignment_score: null,
  eligible_at: date,
  issued_at: null,
  issued_by: null,
  note: null,
  created_at: date,
  updated_at: date,
  course: { id: 'c1', title: 'Guide' },
  user: { id: 'u1', full_name: 'Aziz', phone: '+998901234567' },
  issuer: null,
  ...overrides,
});
const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe('CertificatesService', () => {
  const prisma = {
    course: { findUnique: jest.fn() },
    assignment: { findMany: jest.fn() },
    certificate: { findUnique: jest.fn(), upsert: jest.fn(), findMany: jest.fn(), count: jest.fn(), update: jest.fn() },
    user: { findMany: jest.fn() },
  };
  const progress = { getCourseProgress: jest.fn(), assertCourseAccess: jest.fn() };
  const stats = { getCourseTestStats: jest.fn() };
  const notifications = { notify: jest.fn() };
  let service: CertificatesService;

  beforeEach(async () => {
    jest.resetAllMocks();
    prisma.course.findUnique.mockResolvedValue(course);
    progress.getCourseProgress.mockResolvedValue({ completed_modules: 8, total_modules: 8 });
    stats.getCourseTestStats.mockResolvedValue({ total_points: 800, score_percent: 80 });
    prisma.assignment.findMany.mockResolvedValue([]);
    prisma.certificate.findUnique.mockResolvedValue(null);
    prisma.certificate.upsert.mockResolvedValue(certRow());
    const moduleRef = await Test.createTestingModule({
      providers: [
        CertificatesService,
        { provide: PrismaService, useValue: prisma },
        { provide: ProgressService, useValue: progress },
        { provide: ProgressStatsService, useValue: stats },
        { provide: NotificationsService, useValue: notifications },
      ],
    }).compile();
    service = moduleRef.get(CertificatesService);
  });

  describe('evaluate', () => {
    it('creates the certificate and notifies on first eligibility', async () => {
      const result = await service.evaluate('u1', 'c1');
      expect(result).toMatchObject({ status: 'ELIGIBLE', final_score: 80, test_score: 80, assignment_score: null });
      expect(prisma.certificate.upsert).toHaveBeenCalled();
      expect(notifications.notify).toHaveBeenCalledWith(['u1'], expect.objectContaining({ type: 'CERTIFICATE_ELIGIBLE' }));
    });

    it('mixes in assignment scores by weight', async () => {
      prisma.assignment.findMany.mockResolvedValue([{ max_points: 100, submissions: [{ score: 50 }] }]);
      const result = await service.evaluate('u1', 'c1');
      expect(result).toMatchObject({ assignment_score: 50, final_score: 71 });
    });

    it('stays NOT_ELIGIBLE while modules remain', async () => {
      progress.getCourseProgress.mockResolvedValue({ completed_modules: 5, total_modules: 8 });
      const result = await service.evaluate('u1', 'c1');
      expect(result.status).toBe('NOT_ELIGIBLE');
      expect(prisma.certificate.upsert).not.toHaveBeenCalled();
      expect(notifications.notify).not.toHaveBeenCalled();
    });

    it('keeps an existing certificate without notifying again', async () => {
      prisma.certificate.findUnique.mockResolvedValue(certRow({ status: 'ISSUED', issued_at: date }));
      const result = await service.evaluate('u1', 'c1');
      expect(result).toMatchObject({ status: 'ISSUED', issued_at: date.toISOString() });
      expect(notifications.notify).not.toHaveBeenCalled();
    });

    it('throws for an unknown course', async () => {
      prisma.course.findUnique.mockResolvedValue(null);
      await expect(service.evaluate('u1', 'x')).rejects.toThrow(NotFoundException);
    });
  });

  it('getMine checks access first', async () => {
    progress.assertCourseAccess.mockRejectedValue(new NotFoundException());
    await expect(service.getMine({ id: 'u1', role: 'USER' }, 'c1')).rejects.toThrow(NotFoundException);
  });

  it('refresh never throws', async () => {
    prisma.course.findUnique.mockRejectedValue(new Error('db'));
    expect(() => service.refresh('u1', 'c1')).not.toThrow();
    await flush();
  });

  it('recalculateCourse checks every student', async () => {
    prisma.user.findMany.mockResolvedValue([{ id: 'u1' }, { id: 'u2' }]);
    await expect(service.recalculateCourse('c1')).resolves.toEqual({ checked: 2, eligible: 2 });
  });

  it('findAll filters', async () => {
    prisma.certificate.findMany.mockResolvedValue([certRow()]);
    prisma.certificate.count.mockResolvedValue(1);
    const result = await service.findAll({ page: 1, limit: 20, sort_order: 'desc', status: 'ELIGIBLE', course_id: 'c1' });
    expect(result.data[0]).toMatchObject({ id: 'cert1', course: { title: 'Guide' } });
    expect(prisma.certificate.findMany.mock.calls[0][0].where).toEqual({ course_id: 'c1', status: 'ELIGIBLE' });
  });

  describe('issue / revert', () => {
    it('issues and notifies', async () => {
      prisma.certificate.findUnique.mockResolvedValue(certRow());
      prisma.certificate.update.mockResolvedValue(certRow({ status: 'ISSUED', issued_at: date, issued_by: 'a1' }));
      await expect(service.issue({ id: 'a1', role: 'ADMIN' }, 'cert1', 'Passport AB123')).resolves.toMatchObject({
        status: 'ISSUED',
      });
      expect(prisma.certificate.update.mock.calls[0][0].data).toMatchObject({ status: 'ISSUED', issued_by: 'a1', note: 'Passport AB123' });
      expect(notifications.notify).toHaveBeenCalledWith(['u1'], expect.objectContaining({ type: 'CERTIFICATE_ISSUED' }));
    });

    it('refuses to issue twice or revert a non-issued one', async () => {
      prisma.certificate.findUnique.mockResolvedValue(certRow({ status: 'ISSUED' }));
      await expect(service.issue({ id: 'a1', role: 'ADMIN' }, 'cert1')).rejects.toThrow(BadRequestException);
      prisma.certificate.findUnique.mockResolvedValue(certRow());
      await expect(service.revertIssue('cert1')).rejects.toThrow(BadRequestException);
    });

    it('throws for a missing certificate', async () => {
      prisma.certificate.findUnique.mockResolvedValue(null);
      await expect(service.revertIssue('x')).rejects.toThrow(NotFoundException);
    });
  });
});
