import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { envs } from '../config/envs';
import { maskPhone } from './eskiz.sms-sender';
import { SMS_SENDER, SmsDeliveryError, type SmsSender } from './sms.types';

/** Sends SMS through the transport chosen by SMS_PROVIDER. */
@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);

  constructor(@Inject(SMS_SENDER) private readonly sender: SmsSender) {}

  /** True when messages only go to the log (no real SMS). */
  get isDryRun(): boolean {
    return this.sender.name === 'log';
  }

  /** Sends a one-time code using SMS_OTP_TEMPLATE. */
  sendOtp(phone: string, code: string): Promise<void> {
    return this.send(phone, envs.SMS_OTP_TEMPLATE.split('{code}').join(code));
  }

  async send(phone: string, message: string): Promise<void> {
    try {
      await this.sender.send(phone, message);
    } catch (error) {
      const reason = error instanceof SmsDeliveryError ? error.message : String(error);
      this.logger.error(`SMS to ${maskPhone(phone)} failed via ${this.sender.name}: ${reason}`);
      throw new ServiceUnavailableException('SMS could not be sent, please try again later');
    }
  }
}
