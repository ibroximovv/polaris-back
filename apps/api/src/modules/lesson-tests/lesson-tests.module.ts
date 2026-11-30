import { Module } from '@nestjs/common';
import { CertificatesModule } from '../certificates/certificates.module';
import { ProgressModule } from '../progress/progress.module';
import { LessonTestsController } from './lesson-tests.controller';
import { LessonTestsService } from './lesson-tests.service';

@Module({
  imports: [ProgressModule, CertificatesModule],
  controllers: [LessonTestsController],
  providers: [LessonTestsService],
})
export class LessonTestsModule {}
