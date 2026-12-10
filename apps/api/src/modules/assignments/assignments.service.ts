import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  ASSIGNMENT_WS_EVENTS,
  type Assignment,
  type AssignmentForStudent,
  type FeedbackItem,
  type PaginatedResponse,
  type Submission,
} from '@nestjs-template/types';
import type { Queue } from 'bullmq';
import { join } from 'node:path';
import { buildPaginationMeta } from '../../common/base/base.service';
import type { Prisma } from '../../generated/prisma/client';
import { addJob } from '../../jobs/enqueue';
import { QUEUES } from '../../jobs/queues';
import { FfmpegService } from '../../media/ffmpeg.service';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimeService } from '../../realtime/realtime.service';
import { StorageService } from '../../storage/storage.service';
import type { AuthUser } from '../auth/auth.types';
import { isStaff } from '../auth/roles';
import { CertificatesService } from '../certificates/certificates.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ProgressService } from '../progress/progress.service';
import { UploadsService } from '../uploads/uploads.service';
import {
  countsAsAttempt,
  submissionInclude,
  type SubmissionRow,
  toAssignmentResponse,
  toFeedbackResponse,
  toSubmissionResponse,
} from './assignments.utils';
import type {
  CreateSubmissionDto,
  FeedbackItemDto,
  ReviewSubmissionDto,
  SubmissionQueryDto,
  UpsertAssignmentDto,
} from './dto/assignment.dto';

export const SUBMISSION_CHECK_JOB = 'check';

export interface SubmissionJobData {
  submission_id: string;
}

/**
 * Practical assignments (block 05, without AI for now): one per module, opened once every lesson
 * of the module is completed. The student uploads a video (resumable upload), a SUBMISSIONS job
 * checks it with ffprobe (video stream, length), then staff review it with points, a comment and
 * time-stamped remarks. Reviewed scores feed the certificate.
 */
@Injectable()
export class AssignmentsService {
  private readonly logger = new Logger(AssignmentsService.name);

  constructor(
    @InjectQueue(QUEUES.SUBMISSIONS) private readonly queue: Queue<SubmissionJobData>,
    private readonly prisma: PrismaService,
    private readonly uploads: UploadsService,
    private readonly storage: StorageService,
    private readonly ffmpeg: FfmpegService,
    private readonly progress: ProgressService,
    private readonly certificates: CertificatesService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeService,
  ) {}

  // --- Assignments (admin) ------------------------------------------------------

  /** Creates or updates the assignment of a module. */
  async upsert(moduleId: string, dto: UpsertAssignmentDto): Promise<Assignment> {
    const module = await this.prisma.courseModule.findUnique({ where: { id: moduleId }, select: { id: true } });
    if (!module) throw new NotFoundException(`Module #${moduleId} not found`);
    const data = {
      title: dto.title,
      instructions: dto.instructions,
      ...(dto.languages !== undefined ? { languages: dto.languages } : {}),
      ...(dto.max_duration_seconds !== undefined ? { max_duration_seconds: dto.max_duration_seconds } : {}),
      ...(dto.max_attempts !== undefined ? { max_attempts: dto.max_attempts } : {}),
      ...(dto.max_points !== undefined ? { max_points: dto.max_points } : {}),
    };
    const record = await this.prisma.assignment.upsert({
      where: { module_id: moduleId },
      create: { module_id: moduleId, ...data },
      update: data,
    });
    return toAssignmentResponse(record);
  }

  /** Deletes the assignment with every submission and their videos. */
  async remove(id: string): Promise<void> {
    await this.findAssignmentOrFail(id);
    const submissions = await this.prisma.submission.findMany({ where: { assignment_id: id }, select: { upload_id: true } });
    await this.prisma.assignment.delete({ where: { id } });
    await this.uploads.deleteUploads(submissions.map((submission) => submission.upload_id));
  }

  // --- Student side -----------------------------------------------------------------

  /** The module's assignment. Students: only after every lesson of the module is completed. */
  async findForModule(user: AuthUser, moduleId: string): Promise<AssignmentForStudent> {
    const assignment = await this.prisma.assignment.findUnique({ where: { module_id: moduleId } });
    if (!assignment) throw new NotFoundException(`Module #${moduleId} has no assignment`);
    await this.assertOpen(user, moduleId);
    const submissions = await this.prisma.submission.findMany({
      where: { assignment_id: assignment.id, user_id: user.id },
      select: { status: true, score: true },
    });
    const used = submissions.filter((submission) => countsAsAttempt(submission.status)).length;
    const scores = submissions.filter((s) => s.status === 'REVIEWED' && s.score !== null).map((s) => s.score as number);
    return {
      ...toAssignmentResponse(assignment),
      attempts_used: used,
      attempts_left: assignment.max_attempts === null ? null : Math.max(0, assignment.max_attempts - used),
      best_score: scores.length > 0 ? Math.max(...scores) : null,
    };
  }

  /** Attaches the student's uploaded video as a new submission and queues the check. */
  async submit(user: AuthUser, assignmentId: string, dto: CreateSubmissionDto): Promise<Submission> {
    const assignment = await this.findAssignmentOrFail(assignmentId);
    await this.assertOpen(user, assignment.module_id);
    if (assignment.languages.length > 0 && !assignment.languages.includes(dto.language)) {
      throw new BadRequestException(`language must be one of: ${assignment.languages.join(', ')}`);
    }
    if (assignment.max_attempts !== null) {
      const used = await this.prisma.submission.count({
        where: { assignment_id: assignmentId, user_id: user.id, status: { not: 'FAILED' } },
      });
      if (used >= assignment.max_attempts) {
        throw new ForbiddenException(`No attempts left (${assignment.max_attempts} allowed)`);
      }
    }
    const upload = await this.uploads.getAttachable(dto.upload_id, 'submission');
    this.uploads.assertOwner(user, upload);

    let row: SubmissionRow;
    try {
      row = await this.prisma.submission.create({
        data: { assignment_id: assignmentId, user_id: user.id, upload_id: upload.id, language: dto.language },
        include: submissionInclude,
      });
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code === 'P2002') {
        throw new ConflictException(`Upload #${dto.upload_id} is already attached`);
      }
      throw error;
    }
    await this.enqueueCheck(row.id);
    return this.toResponse(row);
  }

  async mySubmissions(user: AuthUser, assignmentId: string): Promise<Submission[]> {
    await this.findAssignmentOrFail(assignmentId);
    const rows = await this.prisma.submission.findMany({
      where: { assignment_id: assignmentId, user_id: user.id },
      include: submissionInclude,
      orderBy: { created_at: 'desc' },
    });
    return Promise.all(rows.map((row) => this.toResponse(row)));
  }

  /** Owner or staff. */
  async getSubmission(user: AuthUser, id: string): Promise<Submission> {
    const row = await this.findSubmissionOrFail(id);
    if (!isStaff(user.role) && row.user_id !== user.id) throw new NotFoundException(`Submission #${id} not found`);
    return this.toResponse(row);
  }

  // --- Staff review ------------------------------------------------------------------

  /** Review queue and history (status=READY = waiting for review). */
  async listSubmissions(query: SubmissionQueryDto): Promise<PaginatedResponse<Submission>> {
    const { page, limit, sort_order: sortOrder, status, assignment_id, course_id, user_id, search } = query;
    const where: Prisma.SubmissionWhereInput = {
      ...(status ? { status } : {}),
      ...(assignment_id ? { assignment_id } : {}),
      ...(user_id ? { user_id } : {}),
      ...(course_id ? { assignment: { module: { course_id } } } : {}),
      ...(search
        ? { user: { OR: [{ full_name: { contains: search, mode: 'insensitive' } }, { phone: { contains: search } }] } }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.submission.findMany({
        where,
        include: submissionInclude,
        orderBy: { created_at: sortOrder },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.submission.count({ where }),
    ]);
    return { data: await Promise.all(rows.map((row) => this.toResponse(row))), meta: buildPaginationMeta(page, limit, total) };
  }

  /** Points and an overall comment; notifies the student and re-checks the certificate. */
  async review(actor: AuthUser, id: string, dto: ReviewSubmissionDto): Promise<Submission> {
    const row = await this.findSubmissionOrFail(id);
    if (row.status === 'FAILED' || row.status === 'UPLOADED' || row.status === 'PROCESSING') {
      throw new BadRequestException(`Submission #${id} is ${row.status} and cannot be reviewed yet`);
    }
    if (dto.score > row.assignment.max_points) {
      throw new BadRequestException(`score must be at most ${row.assignment.max_points}`);
    }
    const updated = await this.prisma.submission.update({
      where: { id },
      data: {
        status: 'REVIEWED',
        score: dto.score,
        review_comment: dto.comment ?? row.review_comment,
        reviewed_by: actor.id,
        reviewed_at: new Date(),
      },
      include: submissionInclude,
    });
    const response = await this.toResponse(updated);
    this.realtime.toUser(updated.user_id, ASSIGNMENT_WS_EVENTS.SUBMISSION_UPDATED, response);
    await this.notifications.notify([updated.user_id], {
      type: 'SUBMISSION_REVIEWED',
      title: 'Vazifa tekshirildi',
      body: `Amaliy vazifangiz baholandi: ${dto.score}/${updated.assignment.max_points}.`,
      data: { assignment_id: updated.assignment_id, submission_id: updated.id },
    });
    this.certificates.refresh(updated.user_id, updated.assignment.module.course_id);
    return response;
  }

  async addFeedback(actor: AuthUser, submissionId: string, dto: FeedbackItemDto): Promise<FeedbackItem> {
    await this.findSubmissionOrFail(submissionId);
    const record = await this.prisma.feedbackItem.create({
      data: { submission_id: submissionId, source: 'STAFF', author_id: actor.id, ...dto },
    });
    return toFeedbackResponse(record);
  }

  async updateFeedback(id: string, dto: Partial<FeedbackItemDto>): Promise<FeedbackItem> {
    await this.findFeedbackOrFail(id);
    return toFeedbackResponse(await this.prisma.feedbackItem.update({ where: { id }, data: dto }));
  }

  async removeFeedback(id: string): Promise<void> {
    await this.findFeedbackOrFail(id);
    await this.prisma.feedbackItem.delete({ where: { id } });
  }

  // --- Worker -----------------------------------------------------------------------

  /**
   * SUBMISSIONS job: the video must have a video stream and fit max_duration_seconds.
   * (The AI analysis step will run here later.)
   */
  async check(submissionId: string): Promise<{ status: string }> {
    const row = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      include: { ...submissionInclude, assignment: { select: { max_points: true, max_duration_seconds: true, module: { select: { course_id: true } } } } },
    });
    if (!row) return { status: 'skipped (deleted)' };
    if (row.status !== 'UPLOADED' && row.status !== 'PROCESSING') return { status: `skipped (${row.status})` };

    await this.prisma.submission.update({ where: { id: row.id }, data: { status: 'PROCESSING' } });
    const workDir = await this.ffmpeg.createWorkDir('submission');
    let failure: string | null = null;
    let duration: number | null = null;
    try {
      const input = join(workDir, 'source');
      await this.storage.downloadToFile(row.upload.object_key, input);
      const probe = await this.ffmpeg.probe(input).catch(() => null);
      duration = probe?.duration ?? null;
      if (!probe?.has_video) failure = 'The file is not a playable video';
      else if (duration !== null && duration > row.assignment.max_duration_seconds) {
        failure = `The video is ${duration} s long; the limit is ${row.assignment.max_duration_seconds} s`;
      }
    } finally {
      await this.ffmpeg.cleanup(workDir);
    }

    const updated = await this.prisma.submission.update({
      where: { id: row.id },
      data: { status: failure ? 'FAILED' : 'READY', duration_seconds: duration, error: failure },
      include: submissionInclude,
    });
    const response = await this.toResponse(updated);
    this.realtime.toUser(updated.user_id, ASSIGNMENT_WS_EVENTS.SUBMISSION_UPDATED, response);
    if (failure) {
      await this.notifications.notify([updated.user_id], {
        type: 'SUBMISSION_FAILED',
        title: 'Video qabul qilinmadi',
        body: `${failure}. Qayta yuklang (bu urinish hisoblanmaydi).`,
        data: { assignment_id: updated.assignment_id, submission_id: updated.id },
      });
    }
    return { status: failure ? 'failed' : 'ready' };
  }

  // --- Helpers ----------------------------------------------------------------------

  private async enqueueCheck(submissionId: string): Promise<void> {
    try {
      await addJob(this.queue, SUBMISSION_CHECK_JOB, { submission_id: submissionId });
    } catch (error) {
      // The submission stays UPLOADED; the daily job or a retry can pick it up.
      this.logger.error(`Could not queue the check of ${submissionId}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** Students: the course must be visible and paid, and every lesson of the module completed. */
  private async assertOpen(user: AuthUser, moduleId: string): Promise<void> {
    if (isStaff(user.role)) return;
    const module = await this.prisma.courseModule.findUnique({
      where: { id: moduleId },
      select: { course_id: true, lessons: { select: { id: true } } },
    });
    if (!module) throw new NotFoundException(`Module #${moduleId} not found`);
    await this.progress.assertCourseAccess(user, module.course_id);
    await this.progress.assertCanStudy(user, module.course_id);
    const lessonIds = module.lessons.map((lesson) => lesson.id);
    if (lessonIds.length === 0) return;
    const completed = await this.prisma.lessonProgress.count({
      where: { user_id: user.id, lesson_id: { in: lessonIds }, completed_at: { not: null } },
    });
    if (completed < lessonIds.length) {
      throw new ForbiddenException('Complete every lesson of the module before the practical assignment');
    }
  }

  private async toResponse(row: SubmissionRow): Promise<Submission> {
    const link = row.upload.status === 'READY' ? await this.uploads.signedUrl(row.upload) : null;
    return toSubmissionResponse(row, link);
  }

  private async findAssignmentOrFail(id: string) {
    const assignment = await this.prisma.assignment.findUnique({ where: { id } });
    if (!assignment) throw new NotFoundException(`Assignment #${id} not found`);
    return assignment;
  }

  private async findSubmissionOrFail(id: string): Promise<SubmissionRow> {
    const row = await this.prisma.submission.findUnique({ where: { id }, include: submissionInclude });
    if (!row) throw new NotFoundException(`Submission #${id} not found`);
    return row;
  }

  private async findFeedbackOrFail(id: string) {
    const record = await this.prisma.feedbackItem.findUnique({ where: { id } });
    if (!record) throw new NotFoundException(`Feedback #${id} not found`);
    return record;
  }
}
