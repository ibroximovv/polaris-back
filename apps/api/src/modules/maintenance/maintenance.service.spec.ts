import { getQueueToken } from '@nestjs/bullmq';
import { ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { envs } from '../../config/envs';
import { QUEUES } from '../../jobs/queues';
import { PrismaService } from '../../prisma/prisma.service';
import { CertificatesService } from '../certificates/certificates.service';
import { PaymentRemindersService } from '../payments/payment-reminders.service';
import { UploadsService } from '../uploads/uploads.service';
import { MaintenanceService } from './maintenance.service';

describe('MaintenanceService', () => {
  const queue = { upsertJobScheduler: jest.fn(), add: jest.fn() };
  const submissionsQueue = { add: jest.fn() };
  const prisma = {
    otpCode: { deleteMany: jest.fn() },
    upload: { findMany: jest.fn() },
    submission: { findMany: jest.fn() },
    course: { findMany: jest.fn() },
    certificate: { count: jest.fn() },
  };
  const uploads = { deleteUploads: jest.fn() };
  const certificates = { recalculateCourse: jest.fn() };
  const reminders = { run: jest.fn() };
  let service: MaintenanceService;

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        MaintenanceService,
        { provide: getQueueToken(QUEUES.MAINTENANCE), useValue: queue },
        { provide: getQueueToken(QUEUES.SUBMISSIONS), useValue: submissionsQueue },
        { provide: PrismaService, useValue: prisma },
        { provide: UploadsService, useValue: uploads },
        { provide: CertificatesService, useValue: certificates },
        { provide: PaymentRemindersService, useValue: reminders },
      ],
    }).compile();
    service = moduleRef.get(MaintenanceService);
  });

  it('schedules the daily job in the background and survives Redis errors', async () => {
    queue.upsertJobScheduler.mockReturnValue(new Promise(() => undefined));
    expect(service.onApplicationBootstrap()).toBeUndefined();
    queue.upsertJobScheduler.mockReset();
    await service.schedule();
    expect(queue.upsertJobScheduler).toHaveBeenCalledWith(
      'daily',
      { pattern: envs.MAINTENANCE_CRON, tz: envs.CRON_TIMEZONE },
      { name: 'daily' },
    );
    queue.upsertJobScheduler.mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(service.schedule()).resolves.toBeUndefined();
  });

  it('enqueueNow adds a job, 503 when the queue is down', async () => {
    queue.add.mockResolvedValue({ id: '7' });
    await expect(service.enqueueNow()).resolves.toEqual({ job_id: '7' });
    queue.add.mockRejectedValue(new Error('down'));
    await expect(service.enqueueNow()).rejects.toThrow(ServiceUnavailableException);
  });

  it('runDaily cleans up, sweeps certificates and sends payment reminders', async () => {
    const now = new Date('2026-06-01T03:00:00.000Z');
    prisma.otpCode.deleteMany.mockResolvedValue({ count: 4 });
    prisma.upload.findMany.mockResolvedValue([{ id: 'up1' }]);
    prisma.submission.findMany.mockResolvedValue([{ id: 's1' }]);
    submissionsQueue.add.mockResolvedValue({ id: 'j1' });
    prisma.course.findMany.mockResolvedValue([{ id: 'c1' }, { id: 'c2' }]);
    prisma.certificate.count.mockResolvedValueOnce(1).mockResolvedValueOnce(3);
    certificates.recalculateCourse.mockResolvedValue({ checked: 5, eligible: 2 });
    reminders.run.mockResolvedValue({ due_soon: 2, overdue: 1 });

    await expect(service.runDaily(now)).resolves.toEqual({
      expired_otp_codes: 4,
      stale_uploads: 1,
      requeued_submissions: 1,
      courses_checked: 2,
      students_checked: 10,
      newly_eligible: 2,
      payment_reminders_due_soon: 2,
      payment_reminders_overdue: 1,
    });
    expect(reminders.run).toHaveBeenCalledWith(now);
    expect(prisma.otpCode.deleteMany).toHaveBeenCalledWith({ where: { expires_at: { lt: now } } });
    expect(prisma.upload.findMany.mock.calls[0][0].where.created_at.lt).toEqual(
      new Date(now.getTime() - envs.PENDING_UPLOAD_TTL * 1000),
    );
    expect(uploads.deleteUploads).toHaveBeenCalledWith(['up1']);
    expect(submissionsQueue.add).toHaveBeenCalledWith('check', { submission_id: 's1' }, undefined);
  });
});
