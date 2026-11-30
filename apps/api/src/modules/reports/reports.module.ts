import { Module } from '@nestjs/common';
import { CertificatesModule } from '../certificates/certificates.module';
import { ProgressModule } from '../progress/progress.module';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

@Module({
  imports: [ProgressModule, CertificatesModule],
  controllers: [ReportsController],
  providers: [ReportsService],
})
export class ReportsModule {}
