import { Module } from '@nestjs/common';
import { CourseAccessService } from './course-access.service';
import { INSTALLMENT_CONFIG, installmentConfigFromEnvs } from './installment.config';

/**
 * Course access by payment, kept apart from PaymentsModule so learning modules (progress,
 * assignments) can import it without the payment providers and notifications.
 */
@Module({
  providers: [CourseAccessService, { provide: INSTALLMENT_CONFIG, useFactory: installmentConfigFromEnvs }],
  exports: [CourseAccessService, INSTALLMENT_CONFIG],
})
export class CourseAccessModule {}
