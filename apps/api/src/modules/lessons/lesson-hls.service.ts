import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { envs } from '../../config/envs';
import { addJob } from '../../jobs/enqueue';
import { QUEUES } from '../../jobs/queues';
import { FfmpegService } from '../../media/ffmpeg.service';
import { HLS_PLAYLIST, rewritePlaylist } from '../../media/ffmpeg.utils';
import { PrismaService } from '../../prisma/prisma.service';
import { StorageService } from '../../storage/storage.service';

export const HLS_JOB = 'hls-transcode';

export interface HlsJobData {
  video_id: string;
  /** The upload the job was queued for; a replaced video makes the job a no-op. */
  upload_id: string;
}

const CONTENT_TYPES: Record<string, string> = {
  '.m3u8': 'application/vnd.apple.mpegurl',
  '.ts': 'video/mp2t',
};

/** Object key prefix of a video's HLS files; includes the upload id so a replacement never mixes files. */
export const hlsPrefix = (videoId: string, uploadId: string): string => `hls/${videoId}/${uploadId}`;

/**
 * BE-17: uploaded lesson videos are transcoded to HLS by a MEDIA job (ffmpeg). The playlist is
 * served by the API with every segment as a short-lived signed link, so the bucket stays private.
 */
@Injectable()
export class LessonHlsService {
  private readonly logger = new Logger(LessonHlsService.name);

  constructor(
    @InjectQueue(QUEUES.MEDIA) private readonly queue: Queue<HlsJobData>,
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly ffmpeg: FfmpegService,
  ) {}

  /** Marks the video PENDING and queues the transcode. Without HLS (or Redis) the plain file still plays. */
  async enqueue(videoId: string, uploadId: string): Promise<void> {
    if (!envs.HLS_ENABLED) return;
    await this.prisma.lessonVideo.update({ where: { id: videoId }, data: { hls_status: 'PENDING', hls_error: null } });
    try {
      await addJob(this.queue, HLS_JOB, { video_id: videoId, upload_id: uploadId }, { jobId: `hls-${videoId}-${uploadId}-${Date.now()}` });
    } catch (error) {
      const message = `Could not queue HLS transcoding: ${error instanceof Error ? error.message : String(error)}`;
      this.logger.error(message);
      await this.prisma.lessonVideo.update({ where: { id: videoId }, data: { hls_status: 'FAILED', hls_error: message } });
    }
  }

  /** Admin retry, e.g. after FAILED. */
  async retry(lessonId: string): Promise<void> {
    const video = await this.prisma.lessonVideo.findUnique({ where: { lesson_id: lessonId } });
    if (!video?.upload_id) throw new NotFoundException(`Lesson #${lessonId} has no uploaded video`);
    await this.enqueue(video.id, video.upload_id);
  }

  /** The worker: download, probe, transcode, upload, switch the video to READY. */
  async transcode(data: HlsJobData): Promise<{ status: string }> {
    const video = await this.prisma.lessonVideo.findUnique({ where: { id: data.video_id }, include: { upload: true } });
    if (!video?.upload || video.upload_id !== data.upload_id) return { status: 'skipped (video replaced or removed)' };

    await this.prisma.lessonVideo.update({ where: { id: video.id }, data: { hls_status: 'PROCESSING' } });
    const workDir = await this.ffmpeg.createWorkDir('hls');
    const prefix = hlsPrefix(video.id, data.upload_id);
    try {
      const input = join(workDir, 'source');
      await this.storage.downloadToFile(video.upload.object_key, input);
      const probe = await this.ffmpeg.probe(input);
      if (!probe.has_video) throw new Error('The file has no video stream');

      const outDir = join(workDir, 'out');
      await mkdir(outDir);
      await this.ffmpeg.transcodeHls(input, outDir, {
        maxHeight: envs.HLS_MAX_HEIGHT,
        segmentSeconds: envs.HLS_SEGMENT_SECONDS,
        hasAudio: probe.has_audio,
      });
      for (const name of await readdir(outDir)) {
        const extension = name.slice(name.lastIndexOf('.'));
        await this.storage.uploadFile(`${prefix}/${name}`, join(outDir, name), CONTENT_TYPES[extension] ?? 'application/octet-stream');
      }

      // The video may have been replaced while transcoding: then the files are not needed.
      const current = await this.prisma.lessonVideo.findUnique({ where: { id: video.id }, select: { upload_id: true } });
      if (current?.upload_id !== data.upload_id) {
        await this.storage.removePrefix(`${prefix}/`);
        return { status: 'discarded (video replaced)' };
      }
      await this.prisma.lessonVideo.update({
        where: { id: video.id },
        data: {
          hls_status: 'READY',
          hls_prefix: prefix,
          hls_error: null,
          // The server now knows the real length; keep an admin-set value.
          ...(video.duration === null && probe.duration ? { duration: probe.duration } : {}),
        },
      });
      return { status: 'ready' };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.prisma.lessonVideo
        .updateMany({ where: { id: video.id, upload_id: data.upload_id }, data: { hls_status: 'FAILED', hls_error: message.slice(0, 1000) } })
        .catch(() => undefined);
      await this.storage.removePrefix(`${prefix}/`);
      throw error;
    } finally {
      await this.ffmpeg.cleanup(workDir);
    }
  }

  /** Media playlist with signed segment links. Access to the lesson is checked by the caller. */
  async playlist(lessonId: string): Promise<string> {
    const video = await this.prisma.lessonVideo.findUnique({ where: { lesson_id: lessonId } });
    if (!video || video.hls_status !== 'READY' || !video.hls_prefix) {
      throw new NotFoundException(`HLS is not ready for lesson #${lessonId}`);
    }
    const prefix = video.hls_prefix;
    const text = await this.storage.readText(`${prefix}/${HLS_PLAYLIST}`);
    return rewritePlaylist(text, async (segment) => (await this.storage.getDownloadUrl(`${prefix}/${segment}`)).url);
  }

  /** Deletes the HLS files of a video (on replace/remove/lesson delete). */
  async removeFiles(prefix: string | null): Promise<void> {
    if (prefix) await this.storage.removePrefix(`${prefix}/`);
  }
}
