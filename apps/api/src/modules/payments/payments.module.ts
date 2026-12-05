import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { PaymeController } from './payme/payme.controller';
import { PAYME_CONFIG, paymeConfigFromEnvs } from './payme/payme.config';
import { PaymeService } from './payme/payme.service';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

@Module({
  imports: [NotificationsModule],
  controllers: [PaymentsController, PaymeController],
  providers: [PaymentsService, PaymeService, { provide: PAYME_CONFIG, useFactory: paymeConfigFromEnvs }],
  exports: [PaymentsService],
})
export class PaymentsModule {}
