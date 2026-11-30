import { Logger } from '@nestjs/common';
import type { PushMessage, PushResult, PushSender } from './push.types';

/** Development transport: writes pushes to the log. */
export class LogPushSender implements PushSender {
  readonly name = 'log';
  private readonly logger = new Logger(LogPushSender.name);

  async send(tokens: string[], message: PushMessage): Promise<PushResult> {
    this.logger.log(`Push to ${tokens.length} device(s): ${message.title}: ${message.body}`);
    return { invalidTokens: [] };
  }
}
