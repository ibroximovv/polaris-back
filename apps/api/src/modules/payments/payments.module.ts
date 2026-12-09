import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { CourseAccessModule } from './access/course-access.module';
import { ClickController } from './click/click.controller';
import { CLICK_CONFIG, clickConfigFromEnvs } from './click/click.config';
import { ClickService } from './click/click.service';
import { OrderPaymentService } from './order-payment.service';
import { PaymentRemindersService } from './payment-reminders.service';
import { PaymeController } from './payme/payme.controller';
import { PAYME_CONFIG, paymeConfigFromEnvs } from './payme/payme.config';
import { PaymeService } from './payme/payme.service';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

@Module({
  imports: [NotificationsModule, CourseAccessModule],
  controllers: [PaymentsController, PaymeController, ClickController],
  providers: [
    PaymentsService,
    OrderPaymentService,
    PaymeService,
    ClickService,
    PaymentRemindersService,
    { provide: PAYME_CONFIG, useFactory: paymeConfigFromEnvs },
    { provide: CLICK_CONFIG, useFactory: clickConfigFromEnvs },
  ],
  exports: [PaymentsService, PaymentRemindersService, CourseAccessModule],
})
export class PaymentsModule {}
