import type { Job } from 'bullmq';
import { BaseProcessor, JobProcessor } from '../../jobs/base.processor';
import { QUEUES } from '../../jobs/queues';
import { HLS_JOB, type HlsJobData, LessonHlsService } from './lesson-hls.service';

/** ffmpeg is CPU heavy: one transcode at a time per worker. */
@JobProcessor(QUEUES.MEDIA, { concurrency: 1 })
export class LessonHlsProcessor extends BaseProcessor<HlsJobData, { status: string }> {
  constructor(private readonly hls: LessonHlsService) {
    super();
  }

  protected async handle(job: Job<HlsJobData, { status: string }>): Promise<{ status: string }> {
    if (job.name === HLS_JOB) return this.hls.transcode(job.data);
    throw new Error(`Unknown media job "${job.name}"`);
  }
}
