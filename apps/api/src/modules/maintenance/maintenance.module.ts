import { Module } from '@nestjs/common';
import { JobsModule } from '../../jobs/jobs.module';
import { QUEUES } from '../../jobs/queues';
import { CertificatesModule } from '../certificates/certificates.module';
import { PaymentsModule } from '../payments/payments.module';
import { UploadsModule } from '../uploads/uploads.module';
import { MaintenanceController } from './maintenance.controller';
import { MaintenanceProcessor } from './maintenance.processor';
import { MaintenanceService } from './maintenance.service';

@Module({
  imports: [JobsModule.registerQueues(QUEUES.MAINTENANCE, QUEUES.SUBMISSIONS), CertificatesModule, UploadsModule, PaymentsModule],
  controllers: [MaintenanceController],
  providers: [MaintenanceService, MaintenanceProcessor],
})
export class MaintenanceModule {}
