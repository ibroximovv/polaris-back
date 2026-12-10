import { Module } from '@nestjs/common';
import { RealtimeModule } from '../../realtime/realtime.module';
import { CourseAccessModule } from '../payments/access/course-access.module';
import { ProgressController } from './progress.controller';
import { ProgressStatsService } from './progress-stats.service';
import { ProgressGateway } from './progress.gateway';
import { ProgressService } from './progress.service';

@Module({
  imports: [RealtimeModule, CourseAccessModule],
  controllers: [ProgressController],
  providers: [ProgressService, ProgressStatsService, ProgressGateway],
  exports: [ProgressService, ProgressStatsService],
})
export class ProgressModule {}
