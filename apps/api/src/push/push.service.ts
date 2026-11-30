import { Inject, Injectable, Logger } from '@nestjs/common';
import { PUSH_SENDER, type PushMessage, type PushResult, type PushSender } from './push.types';

/** Sends pushes through the transport chosen by PUSH_PROVIDER. Never throws: pushes are best effort. */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);

  constructor(@Inject(PUSH_SENDER) private readonly sender: PushSender) {}

  async send(tokens: string[], message: PushMessage): Promise<PushResult> {
    if (tokens.length === 0) return { invalidTokens: [] };
    try {
      return await this.sender.send(tokens, message);
    } catch (error) {
      this.logger.error(`Push via ${this.sender.name} failed: ${error instanceof Error ? error.message : String(error)}`);
      return { invalidTokens: [] };
    }
  }
}
