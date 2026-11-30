import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Certificate, CertificateProgress, PaginatedResponse } from '@nestjs-template/types';
import { buildPaginationMeta } from '../../common/base/base.service';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';
import { NotificationsService } from '../notifications/notifications.service';
import { ProgressStatsService } from '../progress/progress-stats.service';
import { ProgressService } from '../progress/progress.service';
import { assignmentScore, finalScore, isEligible } from './certificates.utils';
import type { CertificateQueryDto } from './dto/certificate.dto';

const certificateInclude = {
  course: { select: { id: true, title: true } },
  user: { select: { id: true, full_name: true, phone: true } },
  issuer: { select: { id: true, full_name: true } },
} as const;
type CertificateRow = Prisma.CertificateGetPayload<{ include: typeof certificateInclude }>;

export function toCertificateResponse(row: CertificateRow): Certificate {
  return {
    id: row.id,
    course: row.course,
    user: row.user,
    status: row.status,
    final_score: row.final_score,
    test_score: row.test_score,
    assignment_score: row.assignment_score,
    eligible_at: row.eligible_at.toISOString(),
    issued_at: row.issued_at?.toISOString() ?? null,
    issued_by: row.issuer,
    note: row.note,
  };
}

/** Reads course data on behalf of the system (also for unpublished courses). */
const systemViewer = (userId: string): AuthUser => ({ id: userId, role: 'ADMIN' });

/**
 * Certificate eligibility (BE-32, BE-33). Scores: tests = earned/total test points; assignments =
 * average best reviewed score; final = weighted by course.test_weight. Eligible when every module
 * is done and final >= course.certificate_min_score. Eligibility is never taken back.
 */
@Injectable()
export class CertificatesService {
  private readonly logger = new Logger(CertificatesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly progressService: ProgressService,
    private readonly statsService: ProgressStatsService,
    private readonly notifications: NotificationsService,
  ) {}

  /** The student's standing; creates the certificate (and notifies) the first time they qualify. */
  async evaluate(userId: string, courseId: string): Promise<CertificateProgress> {
    const viewer = systemViewer(userId);
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true, title: true, test_weight: true, certificate_min_score: true },
    });
    if (!course) throw new NotFoundException(`Course #${courseId} not found`);

    const [progress, stats, assignments, existing] = await Promise.all([
      this.progressService.getCourseProgress(viewer, courseId, userId),
      this.statsService.getCourseTestStats(viewer, courseId, userId),
      this.prisma.assignment.findMany({
        where: { module: { course_id: courseId } },
        select: {
          max_points: true,
          submissions: {
            where: { user_id: userId, status: 'REVIEWED' },
            orderBy: { score: 'desc' },
            take: 1,
            select: { score: true },
          },
        },
      }),
      this.prisma.certificate.findUnique({ where: { user_id_course_id: { user_id: userId, course_id: courseId } } }),
    ]);

    const testScore = stats.total_points > 0 ? stats.score_percent : 100;
    const assignment = assignmentScore(
      assignments.map((item) => ({ max_points: item.max_points, best_score: item.submissions[0]?.score ?? null })),
    );
    const final = finalScore(testScore, assignment, course.test_weight);
    const base = {
      course_id: courseId,
      completed_modules: progress.completed_modules,
      total_modules: progress.total_modules,
      test_score: Math.round(testScore),
      assignment_score: assignment,
      final_score: final,
      test_weight: course.test_weight,
      min_score: course.certificate_min_score,
    };

    let certificate = existing;
    if (!certificate && isEligible({ ...base, min_score: course.certificate_min_score })) {
      certificate = await this.prisma.certificate.upsert({
        where: { user_id_course_id: { user_id: userId, course_id: courseId } },
        create: {
          user_id: userId,
          course_id: courseId,
          final_score: final,
          test_score: base.test_score,
          assignment_score: assignment,
        },
        update: {},
      });
      this.logger.log(`User ${userId} is eligible for the certificate of course ${courseId}`);
      await this.notifications.notify([userId], {
        type: 'CERTIFICATE_ELIGIBLE',
        title: 'Sertifikat tayyor',
        body: `"${course.title}" kursini tugatdingiz (${final} ball). Sertifikatni o'quv markazidan olishingiz mumkin.`,
        data: { course_id: courseId, certificate_id: certificate.id },
      });
    }

    return {
      ...base,
      status: certificate?.status ?? 'NOT_ELIGIBLE',
      certificate_id: certificate?.id ?? null,
      eligible_at: certificate?.eligible_at.toISOString() ?? null,
      issued_at: certificate?.issued_at?.toISOString() ?? null,
    };
  }

  /** For students: the course must be visible to them. */
  async getMine(user: AuthUser, courseId: string): Promise<CertificateProgress> {
    await this.progressService.assertCourseAccess(user, courseId);
    return this.evaluate(user.id, courseId);
  }

  /** Fire and forget after events that may change the result (tests, reviews). */
  refresh(userId: string, courseId: string): void {
    this.evaluate(userId, courseId).catch((error: unknown) => {
      this.logger.error(`Certificate check failed: ${error instanceof Error ? error.message : String(error)}`);
    });
  }

  /** Re-checks every student who started the course (admin action and daily job). */
  async recalculateCourse(courseId: string): Promise<{ checked: number; eligible: number }> {
    const users = await this.prisma.user.findMany({
      where: { lesson_progress: { some: { lesson: { module: { course_id: courseId } } } } },
      select: { id: true },
    });
    let eligible = 0;
    for (const user of users) {
      const result = await this.evaluate(user.id, courseId);
      if (result.status !== 'NOT_ELIGIBLE') eligible += 1;
    }
    return { checked: users.length, eligible };
  }

  async findAll(query: CertificateQueryDto): Promise<PaginatedResponse<Certificate>> {
    const { page, limit, sort_order: sortOrder, course_id, status, search } = query;
    const where: Prisma.CertificateWhereInput = {
      ...(course_id ? { course_id } : {}),
      ...(status ? { status } : {}),
      ...(search
        ? { user: { OR: [{ full_name: { contains: search, mode: 'insensitive' } }, { phone: { contains: search } }] } }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.certificate.findMany({
        where,
        include: certificateInclude,
        orderBy: { eligible_at: sortOrder },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.certificate.count({ where }),
    ]);
    return { data: rows.map(toCertificateResponse), meta: buildPaginationMeta(page, limit, total) };
  }

  /** BE-34: marks the paper certificate as handed over. */
  async issue(actor: AuthUser, id: string, note?: string): Promise<Certificate> {
    const certificate = await this.findOrFail(id);
    if (certificate.status === 'ISSUED') throw new BadRequestException(`Certificate #${id} is already issued`);
    const row = await this.prisma.certificate.update({
      where: { id },
      data: { status: 'ISSUED', issued_at: new Date(), issued_by: actor.id, note: note ?? certificate.note },
      include: certificateInclude,
    });
    await this.notifications.notify([row.user_id], {
      type: 'CERTIFICATE_ISSUED',
      title: 'Sertifikat berildi',
      body: `"${row.course.title}" kursi sertifikati sizga topshirildi.`,
      data: { course_id: row.course_id, certificate_id: row.id },
    });
    return toCertificateResponse(row);
  }

  /** Undo a mistaken "issued" mark. */
  async revertIssue(id: string): Promise<Certificate> {
    const certificate = await this.findOrFail(id);
    if (certificate.status !== 'ISSUED') throw new BadRequestException(`Certificate #${id} is not issued`);
    const row = await this.prisma.certificate.update({
      where: { id },
      data: { status: 'ELIGIBLE', issued_at: null, issued_by: null },
      include: certificateInclude,
    });
    return toCertificateResponse(row);
  }

  private async findOrFail(id: string) {
    const certificate = await this.prisma.certificate.findUnique({ where: { id } });
    if (!certificate) throw new NotFoundException(`Certificate #${id} not found`);
    return certificate;
  }
}
