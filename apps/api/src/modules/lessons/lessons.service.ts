import { Injectable } from '@nestjs/common';
import type { Lesson, LessonDetail, LessonMaterial } from '@nestjs-template/types';
import { BaseService } from '../../common/base/base.service';
import type { CrudRepository } from '../../common/base/crud-repository.interface';
import type { Lesson as LessonRecord } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';
import { toTestSummary } from '../lesson-tests/lesson-tests.utils';
import { ProgressService } from '../progress/progress.service';
import type { CreateLessonDto, UpdateLessonDto } from './dto/create-lesson.dto';
import { LessonHlsService } from './lesson-hls.service';
import { LessonMediaService, materialOrder } from './lesson-media.service';
import { withUpload } from './lesson-media.utils';

export type { LessonRecord };

export function toLessonResponse(record: LessonRecord): Lesson {
  return {
    id: record.id,
    module_id: record.module_id,
    title: record.title,
    description: record.description,
    content: record.content,
    position: record.position,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  };
}

/** Only the plain fields go through the generic repository; media is applied by LessonMediaService. */
function createLessonRepository(
  prisma: PrismaService,
): CrudRepository<LessonRecord, CreateLessonDto, UpdateLessonDto, string> {
  return {
    findMany: ({ skip, take, sortBy, sortOrder }) =>
      prisma.lesson.findMany({
        skip,
        take,
        orderBy: { [sortBy ?? 'created_at']: sortOrder },
      }),
    count: () => prisma.lesson.count(),
    findById: (id) => prisma.lesson.findUnique({ where: { id } }),
    create: ({ module_id, title, description, content, position }) =>
      prisma.lesson.create({
        data: { module_id, title, description, content, position },
      }),
    update: (id, { title, description, content, position }) =>
      prisma.lesson.update({
        where: { id },
        data: { title, description, content, position },
      }),
    delete: async (id) => {
      await prisma.lesson.delete({ where: { id } });
    },
  };
}

@Injectable()
export class LessonsService extends BaseService<LessonRecord, CreateLessonDto, UpdateLessonDto, Lesson, string> {
  protected readonly entityName = 'Lesson';
  protected readonly sortableFields = ['created_at', 'position', 'title'];

  constructor(
    private readonly prisma: PrismaService,
    private readonly progressService: ProgressService,
    private readonly mediaService: LessonMediaService,
    private readonly hls: LessonHlsService,
  ) {
    super(createLessonRepository(prisma));
  }

  protected toResponse(record: LessonRecord): Lesson {
    return toLessonResponse(record);
  }

  /** Creates the lesson with its video, images and files (uploads are checked before anything is written). */
  async create(dto: CreateLessonDto): Promise<LessonDetail> {
    await this.mediaService.checkMedia(null, dto);
    const lesson = await super.create(dto);
    await this.mediaService.applyMedia(lesson.id, dto);
    return this.getDetail(lesson.id);
  }

  /** Updates fields and media; see `LessonMediaInput` for how video/images/files are replaced. */
  async update(id: string, dto: UpdateLessonDto): Promise<LessonDetail> {
    await this.findEntityOrFail(id);
    await this.mediaService.checkMedia(id, dto);
    await super.update(id, dto);
    await this.mediaService.applyMedia(id, dto);
    return this.getDetail(id);
  }

  /** Lesson page: video, guide, ordered materials and test summary. Locked lessons return 403 to students. */
  async findDetail(user: AuthUser, id: string): Promise<LessonDetail> {
    await this.progressService.assertLessonOpen(user, id);
    return this.getDetail(id);
  }

  /** The full lesson without the lock check (admin responses). */
  async getDetail(id: string): Promise<LessonDetail> {
    const lesson = await this.prisma.lesson.findUnique({
      where: { id },
      include: {
        video: { include: withUpload },
        materials: { orderBy: materialOrder, include: withUpload },
        test: { include: { _count: { select: { questions: true } } } },
      },
    });
    if (!lesson) throw this.notFound(id);
    const { video, materials, test, ...record } = lesson;
    return {
      ...toLessonResponse(record),
      video: video ? await this.mediaService.toVideo(video) : null,
      materials: await this.mediaService.toMaterials(materials),
      test: test ? toTestSummary(test) : null,
    };
  }

  /** HLS playlist (signed segments) of an open lesson's video. */
  async hlsPlaylist(user: AuthUser, id: string): Promise<string> {
    await this.progressService.assertLessonOpen(user, id);
    return this.hls.playlist(id);
  }

  /** Materials of an open lesson. */
  async listMaterials(user: AuthUser, id: string): Promise<LessonMaterial[]> {
    await this.progressService.assertLessonOpen(user, id);
    return this.mediaService.listMaterials(id);
  }

  /** Deletes the lesson (video and material rows cascade) and then their uploads and files. */
  async remove(id: string): Promise<void> {
    const [uploadIds, hlsPrefix] = await Promise.all([
      this.mediaService.uploadIdsOfLesson(id),
      this.mediaService.hlsPrefixOfLesson(id),
    ]);
    await super.remove(id);
    await this.mediaService.deleteUploads(uploadIds);
    await this.mediaService.removeHlsFiles(hlsPrefix);
  }
}
