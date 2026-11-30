import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  type AppNotification,
  NOTIFICATION_WS_EVENTS,
  type NotificationType,
  type PaginatedResponse,
  type PushPlatform,
  type UnreadCount,
} from '@nestjs-template/types';
import { buildPaginationMeta } from '../../common/base/base.service';
import type { Notification as NotificationRecord } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PushService } from '../../push/push.service';
import { RealtimeService } from '../../realtime/realtime.service';
import type { NotificationQueryDto } from './dto/notification.dto';

export interface NotifyInput {
  type: NotificationType;
  title: string;
  body: string;
  data?: Record<string, string>;
}

export function toNotificationResponse(record: NotificationRecord): AppNotification {
  const data = record.data !== null && typeof record.data === 'object' && !Array.isArray(record.data) ? record.data : {};
  return {
    id: record.id,
    type: record.type,
    title: record.title,
    body: record.body,
    data: Object.fromEntries(Object.entries(data).map(([key, value]) => [key, String(value)])),
    read_at: record.read_at?.toISOString() ?? null,
    created_at: record.created_at.toISOString(),
  };
}

/**
 * One call delivers a notification three ways: stored (the in-app list), emitted to the user's
 * open sockets and pushed to their registered devices. Socket and push are best effort.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly push: PushService,
  ) {}

  async notify(userIds: string[], input: NotifyInput): Promise<number> {
    const ids = [...new Set(userIds)];
    if (ids.length === 0) return 0;
    const data = input.data ?? {};
    const records = await this.prisma.$transaction(
      ids.map((user_id) =>
        this.prisma.notification.create({ data: { user_id, type: input.type, title: input.title, body: input.body, data } }),
      ),
    );
    for (const record of records) {
      this.realtime.toUser(record.user_id, NOTIFICATION_WS_EVENTS.NEW, toNotificationResponse(record));
    }
    void this.pushToDevices(ids, input, data);
    return records.length;
  }

  /** Admin message: to the given users, or to every active student. */
  async sendFromAdmin(input: { title: string; body: string; user_ids?: string[] }): Promise<{ sent: number }> {
    const userIds =
      input.user_ids ??
      (await this.prisma.user.findMany({ where: { role: 'USER', is_active: true }, select: { id: true } })).map(
        (user) => user.id,
      );
    const sent = await this.notify(userIds, { type: 'SYSTEM', title: input.title, body: input.body });
    return { sent };
  }

  async list(userId: string, query: NotificationQueryDto): Promise<PaginatedResponse<AppNotification>> {
    const { page, limit, unread } = query;
    const where = { user_id: userId, ...(unread ? { read_at: null } : {}) };
    const [rows, total] = await Promise.all([
      this.prisma.notification.findMany({ where, orderBy: { created_at: 'desc' }, skip: (page - 1) * limit, take: limit }),
      this.prisma.notification.count({ where }),
    ]);
    return { data: rows.map(toNotificationResponse), meta: buildPaginationMeta(page, limit, total) };
  }

  async unreadCount(userId: string): Promise<UnreadCount> {
    return { unread: await this.prisma.notification.count({ where: { user_id: userId, read_at: null } }) };
  }

  async markRead(userId: string, id: string): Promise<AppNotification> {
    const record = await this.prisma.notification.findFirst({ where: { id, user_id: userId } });
    if (!record) throw new NotFoundException(`Notification #${id} not found`);
    if (record.read_at) return toNotificationResponse(record);
    return toNotificationResponse(
      await this.prisma.notification.update({ where: { id }, data: { read_at: new Date() } }),
    );
  }

  async markAllRead(userId: string): Promise<UnreadCount> {
    await this.prisma.notification.updateMany({ where: { user_id: userId, read_at: null }, data: { read_at: new Date() } });
    return { unread: 0 };
  }

  /** Registers (or moves to this user) a device token. */
  async registerDevice(userId: string, token: string, platform: PushPlatform): Promise<void> {
    await this.prisma.pushDevice.upsert({
      where: { token },
      create: { user_id: userId, token, platform },
      update: { user_id: userId, platform, last_seen_at: new Date() },
    });
  }

  /** On sign-out: the device stops receiving this user's pushes. */
  async removeDevice(userId: string, token: string): Promise<void> {
    await this.prisma.pushDevice.deleteMany({ where: { token, user_id: userId } });
  }

  private async pushToDevices(userIds: string[], input: NotifyInput, data: Record<string, string>): Promise<void> {
    try {
      const devices = await this.prisma.pushDevice.findMany({ where: { user_id: { in: userIds } }, select: { token: true } });
      const { invalidTokens } = await this.push.send(
        devices.map((device) => device.token),
        { title: input.title, body: input.body, data: { ...data, type: input.type } },
      );
      if (invalidTokens.length > 0) {
        await this.prisma.pushDevice.deleteMany({ where: { token: { in: invalidTokens } } });
      }
    } catch (error) {
      this.logger.error(`Push delivery failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
