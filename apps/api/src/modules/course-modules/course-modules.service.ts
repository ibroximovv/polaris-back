import { BadRequestException, Injectable } from '@nestjs/common';
import type { CourseModule, MediaFile, PaginatedResponse } from '@nestjs-template/types';
import { BaseService, buildPaginationMeta } from '../../common/base/base.service';
import type { CrudRepository } from '../../common/base/crud-repository.interface';
import type { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import type { CourseModule as CourseModuleRecord, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { UploadsService } from '../uploads/uploads.service';
import type { UploadRecord } from '../uploads/uploads.utils';
import type { CreateCourseModuleDto, UpdateCourseModuleDto } from './dto/create-course-module.dto';

export type { CourseModuleRecord };

export const moduleFileOrder = [{ position: 'asc' as const }, { created_at: 'asc' as const }];

/** Prisma include for a module's cover image and files (with their uploads). */
export const withModuleMedia = {
  image: true,
  files: { orderBy: moduleFileOrder, include: { upload: true } },
} as const;

export type CourseModuleWithMedia = CourseModuleRecord & {
  image: UploadRecord | null;
  files: { upload: UploadRecord }[];
};

export function toCourseModuleResponse(
  record: CourseModuleRecord,
  image: MediaFile | null,
  files: MediaFile[],
): CourseModule {
  return {
    id: record.id,
    course_id: record.course_id,
    title: record.title,
    description: record.description,
    image,
    files,
    position: record.position,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  };
}

/** Only the plain fields go through the generic repository; media is handled by the service. */
type ModuleFields = Pick<CreateCourseModuleDto, 'title' | 'description' | 'position'>;

function createCourseModuleRepository(
  prisma: PrismaService,
): CrudRepository<CourseModuleRecord, CreateCourseModuleDto, UpdateCourseModuleDto, string> {
  return {
    findMany: ({ skip, take, sortBy, sortOrder }) =>
      prisma.courseModule.findMany({
        skip,
        take,
        orderBy: { [sortBy ?? 'created_at']: sortOrder },
      }),
    count: () => prisma.courseModule.count(),
    findById: (id) => prisma.courseModule.findUnique({ where: { id } }),
    create: ({ course_id, title, description, position }) =>
      prisma.courseModule.create({
        data: { course_id, title, description, position },
      }),
    update: (id, { title, description, position }) =>
      prisma.courseModule.update({
        where: { id },
        data: { title, description, position },
      }),
    delete: async (id) => {
      await prisma.courseModule.delete({ where: { id } });
    },
  };
}

function assertNoDuplicates(ids: string[]): void {
  if (new Set(ids).size !== ids.length) throw new BadRequestException('file_upload_ids lists an upload more than once');
}

/**
 * Admin CRUD of course modules: a required cover image and optional files, all uploaded through
 * `POST /uploads` first and attached by id. Replaced or removed uploads are deleted with their files.
 * Students read modules through the course outline.
 */
@Injectable()
export class CourseModulesService extends BaseService<
  CourseModuleRecord,
  CreateCourseModuleDto,
  UpdateCourseModuleDto,
  CourseModule,
  string
> {
  protected readonly entityName = 'Module';
  protected readonly sortableFields = ['created_at', 'position', 'title'];

  constructor(
    private readonly prisma: PrismaService,
    private readonly uploads: UploadsService,
  ) {
    super(createCourseModuleRepository(prisma));
  }

  /** Without media; the public methods below return the full shape. */
  protected toResponse(record: CourseModuleRecord): CourseModule {
    return toCourseModuleResponse(record, null, []);
  }

  async findAll(query: PaginationQueryDto): Promise<PaginatedResponse<CourseModule>> {
    const { page, limit, sort_by: sortBy, sort_order: sortOrder } = query;
    if (sortBy !== undefined && !this.sortableFields.includes(sortBy)) {
      throw new BadRequestException(`Cannot sort Module by "${sortBy}". Allowed: ${this.sortableFields.join(', ')}`);
    }
    const [items, total] = await Promise.all([
      this.prisma.courseModule.findMany({
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { [sortBy ?? 'created_at']: sortOrder },
        include: withModuleMedia,
      }),
      this.prisma.courseModule.count(),
    ]);
    return {
      data: await Promise.all(items.map((item) => this.toFullResponse(item))),
      meta: buildPaginationMeta(page, limit, total),
    };
  }

  async findOne(id: string): Promise<CourseModule> {
    return this.toFullResponse(await this.findWithMediaOrFail(id));
  }

  async create(dto: CreateCourseModuleDto): Promise<CourseModule> {
    const fileIds = dto.file_upload_ids ?? [];
    assertNoDuplicates(fileIds);
    if (fileIds.includes(dto.image_upload_id)) {
      throw new BadRequestException('The image cannot also be listed in file_upload_ids');
    }
    await this.uploads.getAttachable(dto.image_upload_id, 'image');
    for (const id of fileIds) await this.uploads.getAttachable(id, 'material');

    const fields: ModuleFields = {
      title: dto.title,
      description: dto.description,
      position: dto.position,
    };
    try {
      const created = await this.prisma.courseModule.create({
        data: {
          ...fields,
          course_id: dto.course_id,
          image_upload_id: dto.image_upload_id,
          files: {
            create: fileIds.map((upload_id, position) => ({
              upload_id,
              position,
            })),
          },
        },
        include: withModuleMedia,
      });
      return this.toFullResponse(created);
    } catch (error) {
      throw this.mapError(error);
    }
  }

  /**
   * Updates fields and media. A new `image_upload_id` replaces the image; `file_upload_ids` is the
   * full new list of files (kept ids stay, missing ones are deleted, new ones are attached, in order).
   */
  async update(id: string, dto: UpdateCourseModuleDto): Promise<CourseModule> {
    const current = await this.findWithMediaOrFail(id);
    const currentFileIds = current.files.map((file) => file.upload.id);

    const nextImageId = dto.image_upload_id;
    const newImage = nextImageId !== undefined && nextImageId !== current.image_upload_id;
    if (newImage) await this.uploads.getAttachable(nextImageId, 'image');

    const fileIds = dto.file_upload_ids;
    let removedFileIds: string[] = [];
    if (fileIds) {
      assertNoDuplicates(fileIds);
      const imageId = nextImageId ?? current.image_upload_id;
      if (imageId && fileIds.includes(imageId)) {
        throw new BadRequestException('The image cannot also be listed in file_upload_ids');
      }
      for (const uploadId of fileIds) {
        if (!currentFileIds.includes(uploadId)) await this.uploads.getAttachable(uploadId, 'material');
      }
      removedFileIds = currentFileIds.filter((uploadId) => !fileIds.includes(uploadId));
    }

    const fields: ModuleFields = {
      title: dto.title,
      description: dto.description,
      position: dto.position,
    };
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.courseModule.update({
          where: { id },
          data: {
            ...fields,
            ...(newImage ? { image_upload_id: nextImageId } : {}),
          },
        });
        if (fileIds) await syncModuleFiles(tx, id, fileIds, removedFileIds);
      });
    } catch (error) {
      throw this.mapError(error, id);
    }

    const replacedImage = newImage && current.image_upload_id ? [current.image_upload_id] : [];
    await this.uploads.deleteUploads([...replacedImage, ...removedFileIds]);
    return this.findOne(id);
  }

  /** Deletes the module (file rows cascade), then its image and file uploads. */
  async remove(id: string): Promise<void> {
    const current = await this.findWithMediaOrFail(id);
    await super.remove(id);
    await this.uploads.deleteUploads([
      ...(current.image_upload_id ? [current.image_upload_id] : []),
      ...current.files.map((file) => file.upload.id),
    ]);
  }

  /** Signs the image and file links of a module loaded with `withModuleMedia`. */
  async toFullResponse(record: CourseModuleWithMedia): Promise<CourseModule> {
    const [image, files] = await Promise.all([
      record.image ? this.uploads.toMediaFile(record.image) : null,
      Promise.all(record.files.map((file) => this.uploads.toMediaFile(file.upload))),
    ]);
    return toCourseModuleResponse(record, image, files);
  }

  private async findWithMediaOrFail(id: string): Promise<CourseModuleWithMedia> {
    const record = await this.prisma.courseModule.findUnique({
      where: { id },
      include: withModuleMedia,
    });
    if (!record) throw this.notFound(id);
    return record;
  }
}

/** Removes dropped files, then sets the position of every listed upload (creating new rows). */
async function syncModuleFiles(
  tx: Prisma.TransactionClient,
  moduleId: string,
  uploadIds: string[],
  removed: string[],
): Promise<void> {
  if (removed.length > 0)
    await tx.courseModuleFile.deleteMany({
      where: { module_id: moduleId, upload_id: { in: removed } },
    });
  for (const [position, upload_id] of uploadIds.entries()) {
    await tx.courseModuleFile.upsert({
      where: { upload_id },
      create: { module_id: moduleId, upload_id, position },
      update: { position },
    });
  }
}
