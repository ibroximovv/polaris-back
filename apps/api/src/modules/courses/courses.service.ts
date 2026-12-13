import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Course, CourseDetail, MediaFile, PaginatedResponse, PublicCourseDetail } from '@nestjs-template/types';
import { BaseService, buildPaginationMeta } from '../../common/base/base.service';
import type { CrudRepository } from '../../common/base/crud-repository.interface';
import type { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import type { Course as CourseRecord, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';
import { toTestSummary } from '../lesson-tests/lesson-tests.utils';
import { orderedLessonSelect, toLessonOutline, toOrderedLesson } from '../progress/progress.utils';
import type { CreateCourseDto } from './dto/create-course.dto';
import type { UpdateCourseDto } from './dto/update-course.dto';
import { isStaff } from '../auth/roles';
import { moduleFileOrder } from '../course-modules/course-modules.service';
import { UploadsService } from '../uploads/uploads.service';
import type { UploadRecord } from '../uploads/uploads.utils';
import { installmentOptions } from '../payments/installments.utils';

export type { CourseRecord };

/** Prisma include for the uploaded cover image. */
export const withCourseCover = { cover: true } as const;

export type CourseWithCover = CourseRecord & { cover?: UploadRecord | null };

/**
 * `cover` is the signed uploaded image (null for a link or no cover). `cover_url` is what to show:
 * the uploaded image's signed link, otherwise the external link.
 */
export function toCourseResponse(record: CourseRecord, cover: MediaFile | null = null): Course {
  return {
    id: record.id,
    slug: record.slug,
    title: record.title,
    subtitle: record.subtitle,
    description: record.description,
    cover_url: cover?.url ?? record.cover_url,
    cover,
    price: Number(record.price),
    learning_outcomes: record.learning_outcomes ?? [],
    test_weight: record.test_weight,
    certificate_min_score: record.certificate_min_score,
    installment_months: [...(record.installment_months ?? [])].sort((a, b) => a - b),
    is_published: record.is_published,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  };
}

function createCourseRepository(
  prisma: PrismaService,
): CrudRepository<CourseRecord, CreateCourseDto, UpdateCourseDto, string> {
  return {
    findMany: ({ skip, take, sortBy, sortOrder }) =>
      prisma.course.findMany({
        skip,
        take,
        orderBy: { [sortBy ?? 'created_at']: sortOrder },
      }),
    count: () => prisma.course.count(),
    findById: (id) => prisma.course.findUnique({ where: { id } }),
    create: (data) => prisma.course.create({ data }),
    update: (id, data) => prisma.course.update({ where: { id }, data }),
    delete: async (id) => {
      await prisma.course.delete({ where: { id } });
    },
  };
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A course has one cover: an uploaded image or an external link, not both in one request. */
function assertSingleCover(dto: { cover_upload_id?: string | null; cover_url?: string | null }): void {
  if (dto.cover_upload_id && dto.cover_url) {
    throw new BadRequestException('Send either cover_upload_id or cover_url, not both');
  }
}

@Injectable()
export class CoursesService extends BaseService<CourseRecord, CreateCourseDto, UpdateCourseDto, Course, string> {
  protected readonly entityName = 'Course';
  protected readonly sortableFields = ['created_at', 'title', 'price'];

  constructor(
    private readonly prisma: PrismaService,
    private readonly uploads: UploadsService,
  ) {
    super(createCourseRepository(prisma));
  }

  /** Without the uploaded cover; the public methods below sign it. */
  protected toResponse(record: CourseRecord): Course {
    return toCourseResponse(record);
  }

  /** Admins see every course, students only published ones. */
  async findAllFor(user: AuthUser, query: PaginationQueryDto): Promise<PaginatedResponse<Course>> {
    if (isStaff(user.role)) return this.findAll(query);
    return this.findPublished(query);
  }

  /** Every course, drafts included (admin). */
  async findAll(query: PaginationQueryDto): Promise<PaginatedResponse<Course>> {
    return this.list({}, query);
  }

  /** Published courses only; used by students and by the public site (no sign-in). */
  async findPublished(query: PaginationQueryDto): Promise<PaginatedResponse<Course>> {
    return this.list({ is_published: true }, query);
  }

  async findOne(id: string): Promise<Course> {
    return this.toFullResponse(await this.findOrFail(id));
  }

  /** Creates a course; `cover_upload_id` (an image from POST /uploads) becomes its cover. */
  async create(dto: CreateCourseDto): Promise<Course> {
    assertSingleCover(dto);
    if (dto.cover_upload_id) await this.uploads.getAttachable(dto.cover_upload_id, 'image');
    const { cover_upload_id: coverUploadId, ...fields } = dto;
    try {
      const created = await this.prisma.course.create({
        data: { ...fields, ...(coverUploadId ? { cover_upload_id: coverUploadId, cover_url: null } : {}) },
        include: withCourseCover,
      });
      return this.toFullResponse(created);
    } catch (error) {
      throw this.mapError(error);
    }
  }

  /**
   * Updates a course. A new `cover_upload_id` replaces the cover (and clears `cover_url`), `null`
   * removes it, and a new `cover_url` link replaces an uploaded cover. A replaced upload is deleted.
   */
  async update(id: string, dto: UpdateCourseDto): Promise<Course> {
    assertSingleCover(dto);
    const current = await this.findOrFail(id);
    const { cover_upload_id: nextCoverId, ...fields } = dto;
    const data: Prisma.CourseUncheckedUpdateInput = { ...fields };

    if (nextCoverId === null) {
      data.cover_upload_id = null;
    } else if (nextCoverId !== undefined && nextCoverId !== current.cover_upload_id) {
      await this.uploads.getAttachable(nextCoverId, 'image');
      data.cover_upload_id = nextCoverId;
      data.cover_url = null;
    } else if (nextCoverId === undefined && dto.cover_url && current.cover_upload_id) {
      // A link was sent instead of the uploaded image.
      data.cover_upload_id = null;
    }
    const replacedCover =
      current.cover_upload_id && data.cover_upload_id !== undefined && data.cover_upload_id !== current.cover_upload_id
        ? [current.cover_upload_id]
        : [];

    let updated: CourseWithCover;
    try {
      updated = await this.prisma.course.update({ where: { id }, data, include: withCourseCover });
    } catch (error) {
      throw this.mapError(error, id);
    }
    await this.uploads.deleteUploads(replacedCover);
    return this.toFullResponse(updated);
  }

  /** Deletes the course (modules, lessons and progress cascade), then its uploaded cover. */
  async remove(id: string): Promise<void> {
    const current = await this.findOrFail(id);
    await super.remove(id);
    if (current.cover_upload_id) await this.uploads.deleteUploads([current.cover_upload_id]);
  }

  /** Signs the uploaded cover of a course loaded with `withCourseCover`. */
  async toFullResponse(record: CourseWithCover): Promise<Course> {
    return toCourseResponse(record, await this.coverOf(record));
  }

  private async coverOf(record: CourseWithCover): Promise<MediaFile | null> {
    return record.cover ? this.uploads.toMediaFile(record.cover) : null;
  }

  private async findOrFail(id: string): Promise<CourseWithCover> {
    const record = await this.prisma.course.findUnique({ where: { id }, include: withCourseCover });
    if (!record) throw this.notFound(id);
    return record;
  }

  private async list(base: Prisma.CourseWhereInput, query: PaginationQueryDto): Promise<PaginatedResponse<Course>> {
    const { page, limit, sort_by: sortBy, sort_order: sortOrder, search } = query;
    if (sortBy !== undefined && !this.sortableFields.includes(sortBy)) {
      throw new BadRequestException(`Cannot sort Course by "${sortBy}". Allowed: ${this.sortableFields.join(', ')}`);
    }
    const where: Prisma.CourseWhereInput = {
      ...base,
      ...(search ? { title: { contains: search, mode: 'insensitive' } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.course.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { [sortBy ?? 'created_at']: sortOrder },
        include: withCourseCover,
      }),
      this.prisma.course.count({ where }),
    ]);
    return {
      data: await Promise.all(items.map((item) => this.toFullResponse(item))),
      meta: buildPaginationMeta(page, limit, total),
    };
  }

  /** Course with its modules and lessons in learning order. Unpublished courses are hidden from students. */
  async findDetail(user: AuthUser, id: string): Promise<CourseDetail> {
    const course = await this.prisma.course.findUnique({
      where: { id },
      include: {
        cover: true,
        modules: {
          orderBy: [{ position: 'asc' }, { created_at: 'asc' }],
          include: {
            lessons: {
              orderBy: [{ position: 'asc' }, { created_at: 'asc' }],
              select: orderedLessonSelect,
            },
            test: { include: { _count: { select: { questions: true } } } },
            image: true,
            files: { orderBy: moduleFileOrder, include: { upload: true } },
          },
        },
      },
    });
    if (!course || (!course.is_published && !isStaff(user.role))) throw this.notFound(id);
    return {
      ...(await this.toFullResponse(course)),
      modules: await Promise.all(
        course.modules.map(async (module) => ({
          id: module.id,
          course_id: module.course_id,
          title: module.title,
          description: module.description,
          image: module.image ? await this.uploads.toMediaFile(module.image) : null,
          files: await Promise.all(module.files.map((file) => this.uploads.toMediaFile(file.upload))),
          position: module.position,
          created_at: module.created_at.toISOString(),
          updated_at: module.updated_at.toISOString(),
          lessons: module.lessons.map((lesson) => toLessonOutline(toOrderedLesson(lesson))),
          test: module.test ? toTestSummary(module.test) : null,
        })),
      ),
    };
  }

  /**
   * Public course page by id or slug: description, outcomes, module and lesson titles, counts.
   * Only published courses; no lesson content, videos or test questions.
   */
  async findPublicDetail(idOrSlug: string): Promise<PublicCourseDetail> {
    const where: Prisma.CourseWhereInput = UUID_REGEX.test(idOrSlug)
      ? { OR: [{ id: idOrSlug }, { slug: idOrSlug.toLowerCase() }] }
      : { slug: idOrSlug.toLowerCase() };
    const course = await this.prisma.course.findFirst({
      where: { ...where, is_published: true },
      include: {
        cover: true,
        modules: {
          orderBy: [{ position: 'asc' }, { created_at: 'asc' }],
          include: {
            lessons: {
              orderBy: [{ position: 'asc' }, { created_at: 'asc' }],
              select: orderedLessonSelect,
            },
            test: { select: { id: true } },
            image: true,
          },
        },
      },
    });
    if (!course) throw new NotFoundException(`Course "${idOrSlug}" not found`);

    const modules = await Promise.all(
      course.modules.map(async (module) => {
        const lessons = module.lessons.map((lesson) => toLessonOutline(toOrderedLesson(lesson)));
        return {
          id: module.id,
          title: module.title,
          description: module.description,
          image: module.image ? await this.uploads.toMediaFile(module.image) : null,
          position: module.position,
          lessons_count: lessons.length,
          lessons,
          has_test: module.test !== null,
        };
      }),
    );
    return {
      ...(await this.toFullResponse(course)),
      modules_count: modules.length,
      lessons_count: modules.reduce((sum, module) => sum + module.lessons_count, 0),
      total_video_seconds: modules.reduce(
        (sum, module) => sum + module.lessons.reduce((acc, lesson) => acc + (lesson.video_duration ?? 0), 0),
        0,
      ),
      installment_options: installmentOptions(Number(course.price), course.installment_months ?? []),
      modules,
    };
  }
}
