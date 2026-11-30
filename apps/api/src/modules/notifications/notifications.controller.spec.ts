import { Test } from '@nestjs/testing';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

describe('NotificationsController', () => {
  const service = {
    list: jest.fn(),
    unreadCount: jest.fn(),
    markAllRead: jest.fn(),
    registerDevice: jest.fn(),
    removeDevice: jest.fn(),
    sendFromAdmin: jest.fn(),
    markRead: jest.fn(),
  };
  const user = { id: 'u1', role: 'USER' as const };
  let controller: NotificationsController;

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      controllers: [NotificationsController],
      providers: [{ provide: NotificationsService, useValue: service }],
    }).compile();
    controller = moduleRef.get(NotificationsController);
  });

  it('delegates every route to the service', async () => {
    service.list.mockResolvedValue('list');
    service.unreadCount.mockResolvedValue({ unread: 1 });
    service.markAllRead.mockResolvedValue({ unread: 0 });
    service.sendFromAdmin.mockResolvedValue({ sent: 2 });
    service.markRead.mockResolvedValue('read');
    await expect(controller.list(user, { page: 1, limit: 20, sort_order: 'desc' })).resolves.toBe('list');
    await expect(controller.unreadCount(user)).resolves.toEqual({ unread: 1 });
    await expect(controller.readAll(user)).resolves.toEqual({ unread: 0 });
    await controller.registerDevice(user, { token: 't', platform: 'WEB' });
    expect(service.registerDevice).toHaveBeenCalledWith('u1', 't', 'WEB');
    await controller.removeDevice(user, { token: 't' });
    expect(service.removeDevice).toHaveBeenCalledWith('u1', 't');
    await expect(controller.send({ title: 'T', body: 'B' })).resolves.toEqual({ sent: 2 });
    await expect(controller.markRead(user, 'n1')).resolves.toBe('read');
  });
});
