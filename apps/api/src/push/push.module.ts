import { Module } from '@nestjs/common';
import { envs } from '../config/envs';
import { FcmPushSender } from './fcm.push-sender';
import { LogPushSender } from './log.push-sender';
import { PushService } from './push.service';
import { PUSH_SENDER, type PushSender } from './push.types';

export function createPushSender(): PushSender {
  if (envs.PUSH_PROVIDER === 'fcm') {
    return new FcmPushSender({
      projectId: envs.FCM_PROJECT_ID ?? '',
      clientEmail: envs.FCM_CLIENT_EMAIL ?? '',
      privateKey: envs.FCM_PRIVATE_KEY ?? '',
    });
  }
  return new LogPushSender();
}

/** Push notifications to devices (PUSH_PROVIDER, FCM_* envs). */
@Module({
  providers: [{ provide: PUSH_SENDER, useFactory: createPushSender }, PushService],
  exports: [PushService],
})
export class PushModule {}
