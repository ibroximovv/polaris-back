import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger, type OnApplicationBootstrap, ServiceUnavailableException } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { envs } from '../../config/envs';
import { addJob } from '../../jobs/enqueue';
import { QUEUES } from '../../jobs/queues';
import { PrismaService } from '../../prisma/prisma.service';
import { CertificatesService } from '../certificates/certificates.service';
import { PaymentRemindersService } from '../payments/payment-reminders.service';
import { UploadsService } from '../uploads/uploads.service';

export const MAINTENANCE_JOBS = {
  DAILY: 'daily',
} as const;

export interface MaintenanceReport {
  expired_otp_codes: number;
  stale_uploads: number;
  requeued_submissions: number;
  courses_checked: number;
  students_checked: number;
  newly_eligible: number;
  payment_reminders_due_soon: number;
  payment_reminders_overdue: number;
}

/**
 * Daily housekeeping (BE-50): removes expired SMS codes and unfinished uploads, re-queues
 * assignment checks that never ran, and re-checks certificate eligibility of every published
 * course (catches changes the events missed), and sends installment reminders (BE-12).
 */
@Injectable()
export class MaintenanceService implements OnApplicationBootstrap {
  private readonly logger = new Logger(MaintenanceService.name);

  constructor(
    @InjectQueue(QUEUES.MAINTENANCE) private readonly queue: Queue,
    @InjectQueue(QUEUES.SUBMISSIONS) private readonly submissionsQueue: Queue,
    private readonly prisma: PrismaService,
    private readonly uploads: UploadsService,
    private readonly certificates: CertificatesService,
    private readonly paymentReminders: PaymentRemindersService,
  ) {}

  /**
   * Registers (or updates) the cron schedule in the background: with Redis down the call waits
   * until Redis is back, and that must not block the API from starting.
   */
  onApplicationBootstrap(): void {
    if (!envs.CRON_ENABLED) return;
    void this.schedule();
  }

  async schedule(): Promise<void> {
    try {
      await this.queue.upsertJobScheduler(
        MAINTENANCE_JOBS.DAILY,
        { pattern: envs.MAINTENANCE_CRON, tz: envs.CRON_TIMEZONE },
        { name: MAINTENANCE_JOBS.DAILY },
      );
      this.logger.log(`Daily maintenance scheduled: "${envs.MAINTENANCE_CRON}" (${envs.CRON_TIMEZONE})`);
    } catch (error) {
      this.logger.warn(`Could not schedule maintenance: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** Puts a run on the queue now (admin button). */
  async enqueueNow(): Promise<{ job_id: string | null }> {
    try {
      const job = await addJob(this.queue, MAINTENANCE_JOBS.DAILY, {});
      return { job_id: job.id };
    } catch (error) {
      throw new ServiceUnavailableException(`Job queue is unavailable: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async runDaily(now: Date = new Date()): Promise<MaintenanceReport> {
    const { count: expiredOtp } = await this.prisma.otpCode.deleteMany({ where: { expires_at: { lt: now } } });

    const staleBefore = new Date(now.getTime() - envs.PENDING_UPLOAD_TTL * 1000);
    const stale = await this.prisma.upload.findMany({
      where: { status: 'PENDING', created_at: { lt: staleBefore } },
      select: { id: true },
    });
    await this.uploads.deleteUploads(stale.map((upload) => upload.id));

    // Submissions whose check was never queued (Redis was down) or got lost.
    const stuck = await this.prisma.submission.findMany({
      where: { status: 'UPLOADED', created_at: { lt: new Date(now.getTime() - 3600_000) } },
      select: { id: true },
    });
    for (const submission of stuck) {
      await addJob(this.submissionsQueue, 'check', { submission_id: submission.id });
    }

    const courses = await this.prisma.course.findMany({ where: { is_published: true }, select: { id: true } });
    const before = await this.prisma.certificate.count();
    let studentsChecked = 0;
    for (const course of courses) {
      studentsChecked += (await this.certificates.recalculateCourse(course.id)).checked;
    }
    const after = await this.prisma.certificate.count();

    const reminders = await this.paymentReminders.run(now);

    const report: MaintenanceReport = {
      expired_otp_codes: expiredOtp,
      stale_uploads: stale.length,
      requeued_submissions: stuck.length,
      courses_checked: courses.length,
      students_checked: studentsChecked,
      newly_eligible: after - before,
      payment_reminders_due_soon: reminders.due_soon,
      payment_reminders_overdue: reminders.overdue,
    };
    this.logger.log(`Daily maintenance: ${JSON.stringify(report)}`);
    return report;
  }
}
