import { Injectable, NotFoundException } from '@nestjs/common';
import type { DashboardStats } from '@nestjs-template/types';
import ExcelJS from 'exceljs';
import { envs } from '../../config/envs';
import { PrismaService } from '../../prisma/prisma.service';
import { CertificatesService } from '../certificates/certificates.service';
import { ProgressService } from '../progress/progress.service';
import { fillDays, slugifyFileName } from './reports.utils';

const DAY = 86_400_000;

export interface ExcelFile {
  file_name: string;
  buffer: Buffer;
}

const CERTIFICATE_LABELS = { NOT_ELIGIBLE: 'Hali emas', ELIGIBLE: 'Olishga tayyor', ISSUED: 'Berildi' } as const;

/** Admin dashboard figures (BE-38) and Excel exports (BE-39). */
@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly progress: ProgressService,
    private readonly certificates: CertificatesService,
  ) {}

  async dashboard(now: Date = new Date()): Promise<DashboardStats> {
    const since7 = new Date(now.getTime() - 7 * DAY);
    const since30 = new Date(now.getTime() - 30 * DAY);
    const student = { role: 'USER' as const };

    const [
      total,
      active7,
      new7,
      new30,
      blocked,
      verified,
      courses,
      published,
      lessonsCompleted7,
      attempts7,
      attemptAvg,
      pendingReview,
      processing,
      reviewed7,
      eligible,
      issued,
      registrations,
    ] = await Promise.all([
      this.prisma.user.count({ where: student }),
      this.prisma.user.count({
        where: {
          ...student,
          OR: [{ last_login_at: { gte: since7 } }, { lesson_progress: { some: { last_watch_at: { gte: since7 } } } }],
        },
      }),
      this.prisma.user.count({ where: { ...student, created_at: { gte: since7 } } }),
      this.prisma.user.count({ where: { ...student, created_at: { gte: since30 } } }),
      this.prisma.user.count({ where: { ...student, is_active: false } }),
      this.prisma.user.count({ where: { ...student, phone_verified_at: { not: null } } }),
      this.prisma.course.count(),
      this.prisma.course.count({ where: { is_published: true } }),
      this.prisma.lessonProgress.count({ where: { completed_at: { gte: since7 } } }),
      this.prisma.testAttempt.count({ where: { created_at: { gte: since7 } } }),
      this.prisma.testAttempt.aggregate({ where: { created_at: { gte: since30 } }, _avg: { percent: true } }),
      this.prisma.submission.count({ where: { status: 'READY' } }),
      this.prisma.submission.count({ where: { status: { in: ['UPLOADED', 'PROCESSING'] } } }),
      this.prisma.submission.count({ where: { reviewed_at: { gte: since7 } } }),
      this.prisma.certificate.count({ where: { status: 'ELIGIBLE' } }),
      this.prisma.certificate.count({ where: { status: 'ISSUED' } }),
      this.prisma.$queryRaw<{ day: string; count: number }[]>`
        SELECT to_char(created_at AT TIME ZONE 'UTC' AT TIME ZONE ${envs.CRON_TIMEZONE}, 'YYYY-MM-DD') AS day,
               count(*)::int AS count
        FROM users
        WHERE role = 'USER' AND created_at >= ${since30}
        GROUP BY day`,
    ]);

    const average = attemptAvg._avg.percent;
    return {
      students: { total, active_7d: active7, new_7d: new7, new_30d: new30, blocked, phone_verified: verified },
      learning: {
        courses,
        published_courses: published,
        lessons_completed_7d: lessonsCompleted7,
        test_attempts_7d: attempts7,
        average_test_percent_30d: average === null ? null : Math.round(average),
      },
      assignments: { pending_review: pendingReview, processing, reviewed_7d: reviewed7 },
      certificates: { eligible, issued },
      payments: await this.paymentStats(now, since30),
      registrations_30d: fillDays(registrations, 30, now, envs.CRON_TIMEZONE),
    };
  }

  /** Sales and debts (BE-38): paid orders, unpaid ones, overdue installments. */
  private async paymentStats(now: Date, since30: Date): Promise<DashboardStats['payments']> {
    const overdue = { status: 'PENDING', due_date: { lt: now }, plan: { status: 'ACTIVE' } } as const;
    const [revenueTotal, revenue30, pending, activePlans, overdueSum, debtors] = await Promise.all([
      this.prisma.order.aggregate({ where: { status: 'PAID' }, _sum: { amount: true } }),
      this.prisma.order.aggregate({ where: { status: 'PAID', paid_at: { gte: since30 } }, _sum: { amount: true }, _count: true }),
      this.prisma.order.count({
        where: {
          status: 'PENDING',
          OR: [{ plan_id: null }, { plan: { status: 'ACTIVE' }, due_date: { lte: now } }],
        },
      }),
      this.prisma.installmentPlan.count({ where: { status: 'ACTIVE' } }),
      this.prisma.order.aggregate({ where: overdue, _sum: { amount: true }, _count: true }),
      this.prisma.order.findMany({ where: overdue, distinct: ['user_id'], select: { user_id: true } }),
    ]);
    return {
      revenue_total: Number(revenueTotal._sum.amount ?? 0),
      revenue_30d: Number(revenue30._sum.amount ?? 0),
      paid_orders_30d: revenue30._count,
      pending_orders: pending,
      active_installment_plans: activePlans,
      overdue_installments: overdueSum._count,
      overdue_amount: Number(overdueSum._sum.amount ?? 0),
      debtors: debtors.length,
    };
  }

  /**
   * Students as .xlsx. With a course: only students who started it, plus progress, test and
   * assignment scores, final score and certificate status.
   */
  async exportStudents(courseId?: string): Promise<ExcelFile> {
    const workbook = new ExcelJS.Workbook();
    workbook.created = new Date();
    const sheet = workbook.addWorksheet("O'quvchilar");
    const columns: Partial<ExcelJS.Column>[] = [
      { header: 'F.I.Sh.', key: 'full_name', width: 30 },
      { header: 'Telefon', key: 'phone', width: 16 },
      { header: 'Email', key: 'email', width: 26 },
      { header: "Ro'yxatdan o'tgan", key: 'created_at', width: 18, style: { numFmt: 'dd.mm.yyyy hh:mm' } },
      { header: 'Oxirgi kirish', key: 'last_login_at', width: 18, style: { numFmt: 'dd.mm.yyyy hh:mm' } },
      { header: 'Telefon tasdiqlangan', key: 'phone_verified', width: 12 },
      { header: 'Faol', key: 'is_active', width: 8 },
    ];

    let fileName = 'students';
    let users;
    if (courseId) {
      const course = await this.prisma.course.findUnique({ where: { id: courseId }, select: { title: true } });
      if (!course) throw new NotFoundException(`Course #${courseId} not found`);
      fileName = `students-${slugifyFileName(course.title)}`;
      columns.push(
        { header: 'Progress, %', key: 'percent', width: 12 },
        { header: 'Darslar', key: 'lessons', width: 10 },
        { header: 'Modullar', key: 'modules', width: 10 },
        { header: 'Test bali', key: 'test_score', width: 10 },
        { header: 'Vazifa bali', key: 'assignment_score', width: 11 },
        { header: 'Yakuniy ball', key: 'final_score', width: 12 },
        { header: 'Sertifikat', key: 'certificate', width: 16 },
      );
      users = await this.prisma.user.findMany({
        where: { role: 'USER', lesson_progress: { some: { lesson: { module: { course_id: courseId } } } } },
        orderBy: { full_name: 'asc' },
      });
    } else {
      users = await this.prisma.user.findMany({ where: { role: 'USER' }, orderBy: { created_at: 'desc' } });
    }
    sheet.columns = columns;
    sheet.getRow(1).font = { bold: true };
    sheet.views = [{ state: 'frozen', ySplit: 1 }];

    const viewer = (id: string) => ({ id, role: 'ADMIN' as const });
    for (const user of users) {
      const row: Record<string, unknown> = {
        full_name: user.full_name,
        phone: user.phone,
        email: user.email ?? '',
        created_at: user.created_at,
        last_login_at: user.last_login_at ?? '',
        phone_verified: user.phone_verified_at ? 'ha' : "yo'q",
        is_active: user.is_active ? 'ha' : "yo'q",
      };
      if (courseId) {
        const [progress, certificate] = await Promise.all([
          this.progress.getCourseProgress(viewer(user.id), courseId, user.id),
          this.certificates.evaluate(user.id, courseId),
        ]);
        Object.assign(row, {
          percent: progress.percent,
          lessons: `${progress.completed_lessons}/${progress.total_lessons}`,
          modules: `${progress.completed_modules}/${progress.total_modules}`,
          test_score: certificate.test_score,
          assignment_score: certificate.assignment_score ?? '',
          final_score: certificate.final_score,
          certificate: CERTIFICATE_LABELS[certificate.status],
        });
      }
      sheet.addRow(row);
    }

    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    return { file_name: `${fileName}-${new Date().toISOString().slice(0, 10)}.xlsx`, buffer };
  }
}
