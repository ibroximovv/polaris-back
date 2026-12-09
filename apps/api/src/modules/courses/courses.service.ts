import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Course, CourseDetail, PaginatedResponse, PublicCourseDetail } from '@nestjs-template/types';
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
import { installmentOptions } from '../payments/installments.utils';

export type { CourseRecord };

export function toCourseResponse(record: CourseRecord): Course {
  return {
    id: record.id,
    slug: record.slug,
    title: record.title,
    subtitle: record.subtitle,
    description: record.description,
    cover_url: record.cover_url,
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

  protected toResponse(record: CourseRecord): Course {
    return toCourseResponse(record);
  }

  /** Admins see every course, students only published ones. */
  async findAllFor(user: AuthUser, query: PaginationQueryDto): Promise<PaginatedResponse<Course>> {
    if (isStaff(user.role)) return this.findAll(query);
    return this.findPublished(query);
  }

  /** Published courses only; used by students and by the public site (no sign-in). */
  async findPublished(query: PaginationQueryDto): Promise<PaginatedResponse<Course>> {
    const { page, limit, sort_by: sortBy, sort_order: sortOrder, search } = query;
    if (sortBy !== undefined && !this.sortableFields.includes(sortBy)) {
      throw new BadRequestException(`Cannot sort Course by "${sortBy}". Allowed: ${this.sortableFields.join(', ')}`);
    }
    const where: Prisma.CourseWhereInput = {
      is_published: true,
      ...(search ? { title: { contains: search, mode: 'insensitive' } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.course.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { [sortBy ?? 'created_at']: sortOrder },
      }),
      this.prisma.course.count({ where }),
    ]);
    return {
      data: items.map(toCourseResponse),
      meta: buildPaginationMeta(page, limit, total),
    };
  }

  /** Course with its modules and lessons in learning order. Unpublished courses are hidden from students. */
  async findDetail(user: AuthUser, id: string): Promise<CourseDetail> {
    const course = await this.prisma.course.findUnique({
      where: { id },
      include: {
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
      ...toCourseResponse(course),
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
      ...toCourseResponse(course),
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
