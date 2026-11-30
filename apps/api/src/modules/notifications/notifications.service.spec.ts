import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../../prisma/prisma.service';
import { PushService } from '../../push/push.service';
import { RealtimeService } from '../../realtime/realtime.service';
import { NotificationsService, toNotificationResponse } from './notifications.service';

const date = new Date('2026-01-01T00:00:00.000Z');
const row = (overrides: object = {}) => ({
  id: 'n1',
  user_id: 'u1',
  type: 'SYSTEM' as const,
  title: 'Hi',
  body: 'Text',
  data: { course_id: 'c1' },
  read_at: null,
  created_at: date,
  ...overrides,
});
const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe('NotificationsService', () => {
  const prisma = {
    notification: {
      create: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    pushDevice: { findMany: jest.fn(), deleteMany: jest.fn(), upsert: jest.fn() },
    user: { findMany: jest.fn() },
    $transaction: jest.fn(),
  };
  const realtime = { toUser: jest.fn() };
  const push = { send: jest.fn() };
  let service: NotificationsService;

  beforeEach(async () => {
    jest.resetAllMocks();
    prisma.$transaction.mockImplementation(async (ops: Promise<unknown>[]) => Promise.all(ops));
    prisma.notification.create.mockImplementation(async ({ data }) => row({ ...data, id: `n-${data.user_id}` }));
    prisma.pushDevice.findMany.mockResolvedValue([{ token: 't1' }, { token: 'dead' }]);
    push.send.mockResolvedValue({ invalidTokens: ['dead'] });
    const moduleRef = await Test.createTestingModule({
      providers: [
        NotificationsService,
        { provide: PrismaService, useValue: prisma },
        { provide: RealtimeService, useValue: realtime },
        { provide: PushService, useValue: push },
      ],
    }).compile();
    service = moduleRef.get(NotificationsService);
  });

  it('toNotificationResponse stringifies data', () => {
    expect(toNotificationResponse(row({ data: { n: 1 } }))).toMatchObject({ data: { n: '1' }, read_at: null });
  });

  describe('notify', () => {
    it('stores, emits and pushes; removes dead tokens', async () => {
      await expect(service.notify(['u1', 'u2', 'u1'], { type: 'SYSTEM', title: 'T', body: 'B' })).resolves.toBe(2);
      expect(realtime.toUser).toHaveBeenCalledWith('u1', 'notification:new', expect.objectContaining({ id: 'n-u1' }));
      await flush();
      expect(push.send).toHaveBeenCalledWith(['t1', 'dead'], { title: 'T', body: 'B', data: { type: 'SYSTEM' } });
      expect(prisma.pushDevice.deleteMany).toHaveBeenCalledWith({ where: { token: { in: ['dead'] } } });
    });

    it('does nothing without recipients', async () => {
      await expect(service.notify([], { type: 'SYSTEM', title: 'T', body: 'B' })).resolves.toBe(0);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  it('sendFromAdmin defaults to every active student', async () => {
    prisma.user.findMany.mockResolvedValue([{ id: 'u1' }, { id: 'u2' }]);
    await expect(service.sendFromAdmin({ title: 'T', body: 'B' })).resolves.toEqual({ sent: 2 });
    expect(prisma.user.findMany).toHaveBeenCalledWith({ where: { role: 'USER', is_active: true }, select: { id: true } });
  });

  it('list filters unread', async () => {
    prisma.notification.findMany.mockResolvedValue([row()]);
    prisma.notification.count.mockResolvedValue(1);
    const result = await service.list('u1', { page: 1, limit: 20, sort_order: 'desc', unread: true });
    expect(result.meta.total).toBe(1);
    expect(prisma.notification.findMany.mock.calls[0][0].where).toEqual({ user_id: 'u1', read_at: null });
  });

  describe('markRead', () => {
    it("marks the user's notification", async () => {
      prisma.notification.findFirst.mockResolvedValue(row());
      prisma.notification.update.mockResolvedValue(row({ read_at: date }));
      await expect(service.markRead('u1', 'n1')).resolves.toMatchObject({ read_at: date.toISOString() });
    });

    it("does not touch someone else's notification", async () => {
      prisma.notification.findFirst.mockResolvedValue(null);
      await expect(service.markRead('u2', 'n1')).rejects.toThrow(NotFoundException);
    });
  });

  it('markAllRead and unreadCount', async () => {
    await expect(service.markAllRead('u1')).resolves.toEqual({ unread: 0 });
    prisma.notification.count.mockResolvedValue(3);
    await expect(service.unreadCount('u1')).resolves.toEqual({ unread: 3 });
  });

  it('registers and removes devices', async () => {
    await service.registerDevice('u1', 'tok', 'WEB');
    expect(prisma.pushDevice.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { token: 'tok' }, create: { user_id: 'u1', token: 'tok', platform: 'WEB' } }),
    );
    await service.removeDevice('u1', 'tok');
    expect(prisma.pushDevice.deleteMany).toHaveBeenCalledWith({ where: { token: 'tok', user_id: 'u1' } });
  });
});
