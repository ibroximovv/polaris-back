import { Module } from '@nestjs/common';
import { JobsModule } from '../../jobs/jobs.module';
import { QUEUES } from '../../jobs/queues';
import { MediaModule } from '../../media/media.module';
import { RealtimeModule } from '../../realtime/realtime.module';
import { StorageModule } from '../../storage/storage.module';
import { CertificatesModule } from '../certificates/certificates.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ProgressModule } from '../progress/progress.module';
import { UploadsModule } from '../uploads/uploads.module';
import { AssignmentsController } from './assignments.controller';
import { AssignmentsProcessor } from './assignments.processor';
import { AssignmentsService } from './assignments.service';

@Module({
  imports: [
    JobsModule.registerQueues(QUEUES.SUBMISSIONS),
    UploadsModule,
    StorageModule,
    MediaModule,
    ProgressModule,
    CertificatesModule,
    NotificationsModule,
    RealtimeModule,
  ],
  controllers: [AssignmentsController],
  providers: [AssignmentsService, AssignmentsProcessor],
})
export class AssignmentsModule {}
