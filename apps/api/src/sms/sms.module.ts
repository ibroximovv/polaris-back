import { Module } from '@nestjs/common';
import { envs } from '../config/envs';
import { EskizSmsSender } from './eskiz.sms-sender';
import { LogSmsSender } from './log.sms-sender';
import { SmsService } from './sms.service';
import { SMS_SENDER, type SmsSender } from './sms.types';

export function createSmsSender(): SmsSender {
  if (envs.SMS_PROVIDER === 'eskiz') {
    return new EskizSmsSender({
      baseUrl: envs.ESKIZ_BASE_URL,
      email: envs.ESKIZ_EMAIL ?? '',
      password: envs.ESKIZ_PASSWORD ?? '',
      from: envs.ESKIZ_FROM,
    });
  }
  return new LogSmsSender();
}

/** SMS sending (SMS_PROVIDER, ESKIZ_* envs). Import into modules that send SMS. */
@Module({
  providers: [{ provide: SMS_SENDER, useFactory: createSmsSender }, SmsService],
  exports: [SmsService],
})
export class SmsModule {}
