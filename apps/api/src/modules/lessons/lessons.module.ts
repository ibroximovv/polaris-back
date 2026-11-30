import { Module } from '@nestjs/common';
import { JobsModule } from '../../jobs/jobs.module';
import { QUEUES } from '../../jobs/queues';
import { MediaModule } from '../../media/media.module';
import { StorageModule } from '../../storage/storage.module';
import { ProgressModule } from '../progress/progress.module';
import { UploadsModule } from '../uploads/uploads.module';
import { LessonHlsProcessor } from './lesson-hls.processor';
import { LessonHlsService } from './lesson-hls.service';
import { LessonMediaController } from './lesson-media.controller';
import { LessonMediaService } from './lesson-media.service';
import { LessonsController } from './lessons.controller';
import { LessonsService } from './lessons.service';

@Module({
  imports: [ProgressModule, UploadsModule, StorageModule, MediaModule, JobsModule.registerQueues(QUEUES.MEDIA)],
  controllers: [LessonsController, LessonMediaController],
  providers: [LessonsService, LessonMediaService, LessonHlsService, LessonHlsProcessor],
})
export class LessonsModule {}
