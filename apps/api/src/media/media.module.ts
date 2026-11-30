import { Module } from '@nestjs/common';
import { FfmpegService } from './ffmpeg.service';

/** ffmpeg / ffprobe wrapper for video jobs. */
@Module({
  providers: [FfmpegService],
  exports: [FfmpegService],
})
export class MediaModule {}
