import { Logger } from '@nestjs/common';
import type { SmsSender } from './sms.types';

/** Development transport: writes the message to the log instead of sending it. */
export class LogSmsSender implements SmsSender {
  readonly name = 'log';
  private readonly logger = new Logger(LogSmsSender.name);

  async send(phone: string, message: string): Promise<void> {
    this.logger.log(`SMS to ${phone}: ${message}`);
  }
}
