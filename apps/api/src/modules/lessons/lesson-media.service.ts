import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { LessonMaterial, LessonVideo, MaterialType } from '@nestjs-template/types';
import { envs } from '../../config/envs';
import { PrismaService } from '../../prisma/prisma.service';
import { UploadsService } from '../uploads/uploads.service';
import { LessonHlsService } from './lesson-hls.service';
import type { UploadRecord } from '../uploads/uploads.utils';
import type { ReorderMaterialsDto, SetVideoDto, UpdateMaterialDto } from './dto/lesson-media.dto';
import {
  type MaterialWithUpload,
  toMaterialResponse,
  toVideoResponse,
  type VideoWithUpload,
  withUpload,
} from './lesson-media.utils';

export const materialOrder = [{ position: 'asc' as const }, { created_at: 'asc' as const }];

/** Exactly one of upload_id / url. */
function assertOneSource(dto: { upload_id?: string; url?: string }, label: string): void {
  if (Boolean(dto.upload_id) === Boolean(dto.url)) {
    throw new BadRequestException(`${label}: send exactly one of upload_id (a file from POST /uploads) or url`);
  }
}

/** Media fields of a lesson create/update body. */
export interface LessonMediaInput {
  /** Object: set or replace the video. null: remove it. Absent: keep it. */
  video?: SetVideoDto | null;
  /** Full new list of image uploads, in order. Absent: keep the current images. */
  image_upload_ids?: string[];
  /** Full new list of file uploads, in order. Absent: keep the current files. */
  file_upload_ids?: string[];
}

const isUniqueViolation = (error: unknown): boolean => (error as { code?: unknown } | null)?.code === 'P2002';

/**
 * The lesson's video (one) and ordered materials (guide files, images). Files are uploaded through
 * `/uploads` and attached here by `upload_id`, or given as external links. Removing a video or
 * material (or the lesson) deletes its upload and the stored file.
 */
@Injectable()
export class LessonMediaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly uploads: UploadsService,
    private readonly hls: LessonHlsService,
  ) {}

  // --- Video -----------------------------------------------------------------

  /** Sets (or replaces) the lesson video. The replaced upload is deleted. */
  async setVideo(lessonId: string, dto: SetVideoDto): Promise<LessonVideo> {
    await this.assertLessonExists(lessonId);
    assertOneSource(dto, 'video');
    const previous = await this.prisma.lessonVideo.findUnique({
      where: { lesson_id: lessonId },
    });
    let upload: UploadRecord | null = null;
    if (dto.upload_id && dto.upload_id !== previous?.upload_id) {
      upload = await this.uploads.getAttachable(dto.upload_id, 'video');
    }
    const sameUpload = Boolean(dto.upload_id) && dto.upload_id === previous?.upload_id;
    const data = {
      upload_id: dto.upload_id ?? null,
      external_url: dto.url ?? null,
      title: dto.title ?? null,
      duration: dto.duration ?? null,
      // A new file starts without HLS; the same file keeps its copy.
      ...(sameUpload ? {} : { hls_status: 'NONE' as const, hls_prefix: null, hls_error: null }),
    };
    let saved: VideoWithUpload;
    try {
      saved = await this.prisma.lessonVideo.upsert({
        where: { lesson_id: lessonId },
        create: { lesson_id: lessonId, ...data },
        update: data,
        include: withUpload,
      });
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ConflictException(`Upload #${upload?.id ?? dto.upload_id} is already attached`);
      throw error;
    }
    if (previous?.upload_id && previous.upload_id !== saved.upload_id) {
      await this.uploads.deleteUploads([previous.upload_id]);
    }
    if (!sameUpload) {
      await this.hls.removeFiles(previous?.hls_prefix ?? null);
      if (saved.upload_id) {
        await this.hls.enqueue(saved.id, saved.upload_id);
        saved = { ...saved, hls_status: envs.HLS_ENABLED ? 'PENDING' : 'NONE' };
      }
    }
    return this.toVideo(saved);
  }

  async removeVideo(lessonId: string): Promise<void> {
    const video = await this.findVideoOrFail(lessonId);
    await this.prisma.lessonVideo.delete({ where: { lesson_id: lessonId } });
    if (video.upload_id) await this.uploads.deleteUploads([video.upload_id]);
    await this.hls.removeFiles(video.hls_prefix);
  }

  // --- Materials ---------------------------------------------------------------

  async listMaterials(lessonId: string): Promise<LessonMaterial[]> {
    const records = await this.prisma.lessonMaterial.findMany({
      where: { lesson_id: lessonId },
      orderBy: materialOrder,
      include: withUpload,
    });
    return this.toMaterials(records);
  }

  // --- Lesson create/update body ----------------------------------------------

  /**
   * Checks the media of a create/update body before anything is written: one video source,
   * no upload listed twice, and every newly attached upload is free and of the right type.
   * `lessonId` is null on create.
   */
  async checkMedia(lessonId: string | null, input: LessonMediaInput): Promise<void> {
    if (input.video) assertOneSource(input.video, 'video');
    const images = input.image_upload_ids ?? [];
    const files = input.file_upload_ids ?? [];
    const videoUpload = input.video?.upload_id;
    const all = [...images, ...files, ...(videoUpload ? [videoUpload] : [])];
    if (new Set(all).size !== all.length) throw new BadRequestException('An upload is listed more than once');

    const current = lessonId ? await this.currentUploads(lessonId) : { video: null, materials: new Set<string>() };
    if (videoUpload && videoUpload !== current.video) await this.uploads.getAttachable(videoUpload, 'video');
    for (const id of images) if (!current.materials.has(id)) await this.uploads.getAttachable(id, 'image');
    for (const id of files) if (!current.materials.has(id)) await this.uploads.getAttachable(id, 'material');
  }

  /** Applies the media of a create/update body (after `checkMedia`). */
  async applyMedia(lessonId: string, input: LessonMediaInput): Promise<void> {
    if (input.video) {
      await this.setVideo(lessonId, input.video);
    } else if (input.video === null) {
      const video = await this.prisma.lessonVideo.findUnique({
        where: { lesson_id: lessonId },
        select: { id: true },
      });
      if (video) await this.removeVideo(lessonId);
    }
    await this.syncMaterials(lessonId, input.image_upload_ids, input.file_upload_ids);
  }

  /**
   * Makes the uploaded materials match the given lists (a missing list keeps that type as it is).
   * Dropped uploads are deleted. Display order: images, then files, then external links.
   */
  async syncMaterials(lessonId: string, imageIds?: string[], fileIds?: string[]): Promise<void> {
    if (!imageIds && !fileIds) return;
    const existing = await this.prisma.lessonMaterial.findMany({
      where: { lesson_id: lessonId },
      orderBy: materialOrder,
    });
    const uploaded = existing.filter((item) => item.upload_id !== null);
    const currentOf = (type: MaterialType): string[] =>
      uploaded.flatMap((item) => (item.type === type && item.upload_id ? [item.upload_id] : []));
    const next: [MaterialType, string[]][] = [
      ['IMAGE', imageIds ?? currentOf('IMAGE')],
      ['FILE', fileIds ?? currentOf('FILE')],
    ];
    const keep = new Set(next.flatMap(([, ids]) => ids));
    const removed = uploaded.filter((item) => item.upload_id && !keep.has(item.upload_id));
    const attached = new Set(uploaded.flatMap((item) => (item.upload_id ? [item.upload_id] : [])));
    const links = existing.filter((item) => item.upload_id === null);

    try {
      await this.prisma.$transaction(async (tx) => {
        if (removed.length > 0)
          await tx.lessonMaterial.deleteMany({
            where: { id: { in: removed.map((item) => item.id) } },
          });
        let position = 0;
        for (const [type, ids] of next) {
          for (const upload_id of ids) {
            if (attached.has(upload_id)) {
              await tx.lessonMaterial.update({
                where: { upload_id },
                data: { type, position: position++ },
              });
            } else {
              await tx.lessonMaterial.create({
                data: {
                  lesson_id: lessonId,
                  upload_id,
                  type,
                  position: position++,
                },
              });
            }
          }
        }
        for (const link of links)
          await tx.lessonMaterial.update({
            where: { id: link.id },
            data: { position: position++ },
          });
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException('An upload is already attached');
      throw error;
    }
    await this.uploads.deleteUploads(removed.flatMap((item) => (item.upload_id ? [item.upload_id] : [])));
  }

  async updateMaterial(materialId: string, dto: UpdateMaterialDto): Promise<LessonMaterial> {
    await this.findMaterialOrFail(materialId);
    return this.toMaterial(
      await this.prisma.lessonMaterial.update({
        where: { id: materialId },
        data: dto,
        include: withUpload,
      }),
    );
  }

  /** Sets the display order. `material_ids` must list every material of the lesson exactly once. */
  async reorderMaterials(lessonId: string, dto: ReorderMaterialsDto): Promise<LessonMaterial[]> {
    await this.assertLessonExists(lessonId);
    const existing = await this.prisma.lessonMaterial.findMany({
      where: { lesson_id: lessonId },
      select: { id: true },
    });
    const ids = new Set(existing.map((item) => item.id));
    const unknown = dto.material_ids.find((id) => !ids.has(id));
    if (unknown) throw new BadRequestException(`Material #${unknown} does not belong to lesson #${lessonId}`);
    if (dto.material_ids.length !== ids.size) {
      throw new BadRequestException(`material_ids must list all ${ids.size} materials of the lesson`);
    }
    await this.prisma.$transaction(
      dto.material_ids.map((id, position) =>
        this.prisma.lessonMaterial.update({
          where: { id },
          data: { position },
        }),
      ),
    );
    return this.listMaterials(lessonId);
  }

  async removeMaterial(materialId: string): Promise<void> {
    const material = await this.findMaterialOrFail(materialId);
    await this.prisma.lessonMaterial.delete({ where: { id: materialId } });
    if (material.upload_id) await this.uploads.deleteUploads([material.upload_id]);
  }

  // --- Shared ----------------------------------------------------------------

  /** Upload ids of a lesson's video and materials, read before the lesson is deleted. */
  async uploadIdsOfLesson(lessonId: string): Promise<string[]> {
    const [video, materials] = await Promise.all([
      this.prisma.lessonVideo.findUnique({
        where: { lesson_id: lessonId },
        select: { upload_id: true },
      }),
      this.prisma.lessonMaterial.findMany({
        where: { lesson_id: lessonId, upload_id: { not: null } },
        select: { upload_id: true },
      }),
    ]);
    return [video, ...materials].flatMap((item) => (item?.upload_id ? [item.upload_id] : []));
  }

  /** HLS prefix of a lesson's video, read before the lesson is deleted. */
  async hlsPrefixOfLesson(lessonId: string): Promise<string | null> {
    const video = await this.prisma.lessonVideo.findUnique({
      where: { lesson_id: lessonId },
      select: { hls_prefix: true },
    });
    return video?.hls_prefix ?? null;
  }

  retryHls(lessonId: string): Promise<void> {
    return this.hls.retry(lessonId);
  }

  removeHlsFiles(prefix: string | null): Promise<void> {
    return this.hls.removeFiles(prefix);
  }

  /** Call after the lesson is deleted (its video/material rows are gone). */
  deleteUploads(ids: string[]): Promise<void> {
    return this.uploads.deleteUploads(ids);
  }

  async toVideo(record: VideoWithUpload): Promise<LessonVideo> {
    if (record.upload) return toVideoResponse(record, await this.uploads.signedUrl(record.upload));
    return toVideoResponse(record, record.external_url ? { url: record.external_url, expires_at: null } : null);
  }

  async toMaterial(record: MaterialWithUpload): Promise<LessonMaterial> {
    if (record.upload) return toMaterialResponse(record, await this.uploads.signedUrl(record.upload));
    return toMaterialResponse(record, record.external_url ? { url: record.external_url, expires_at: null } : null);
  }

  toMaterials(records: MaterialWithUpload[]): Promise<LessonMaterial[]> {
    return Promise.all(records.map((record) => this.toMaterial(record)));
  }

  private async currentUploads(lessonId: string): Promise<{ video: string | null; materials: Set<string> }> {
    const [video, materials] = await Promise.all([
      this.prisma.lessonVideo.findUnique({
        where: { lesson_id: lessonId },
        select: { upload_id: true },
      }),
      this.prisma.lessonMaterial.findMany({
        where: { lesson_id: lessonId, upload_id: { not: null } },
        select: { upload_id: true },
      }),
    ]);
    return {
      video: video?.upload_id ?? null,
      materials: new Set(materials.flatMap((item) => (item.upload_id ? [item.upload_id] : []))),
    };
  }

  private async assertLessonExists(lessonId: string): Promise<void> {
    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId },
      select: { id: true },
    });
    if (!lesson) throw new NotFoundException(`Lesson #${lessonId} not found`);
  }

  private async findVideoOrFail(lessonId: string) {
    const video = await this.prisma.lessonVideo.findUnique({
      where: { lesson_id: lessonId },
    });
    if (!video) throw new NotFoundException(`Lesson #${lessonId} has no video`);
    return video;
  }

  private async findMaterialOrFail(id: string) {
    const material = await this.prisma.lessonMaterial.findUnique({
      where: { id },
    });
    if (!material) throw new NotFoundException(`Material #${id} not found`);
    return material;
  }
}
