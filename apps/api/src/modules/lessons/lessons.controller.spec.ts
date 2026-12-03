import { Test } from '@nestjs/testing';
import type { AuthUser } from '../auth/auth.types';
import { LessonsController } from './lessons.controller';
import { LessonMediaService } from './lesson-media.service';
import { LessonsService } from './lessons.service';

describe('LessonsController', () => {
  const service = {
    findDetail: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    hlsPlaylist: jest.fn(),
    listMaterials: jest.fn(),
  };
  const media = {
    retryHls: jest.fn(),
    reorderMaterials: jest.fn(),
    updateMaterial: jest.fn(),
    removeMaterial: jest.fn(),
  };
  const user: AuthUser = { id: 'u1', role: 'USER' };
  let controller: LessonsController;

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      controllers: [LessonsController],
      providers: [
        { provide: LessonsService, useValue: service },
        { provide: LessonMediaService, useValue: media },
      ],
    }).compile();
    controller = moduleRef.get(LessonsController);
  });

  it('delegates every route to the service', async () => {
    service.findDetail.mockResolvedValue('detail');
    service.create.mockResolvedValue('created');
    service.update.mockResolvedValue('updated');
    await expect(controller.findOne(user, 'l1')).resolves.toBe('detail');
    await expect(controller.create({ module_id: 'm1', title: 'L' })).resolves.toBe('created');
    await expect(controller.update('l1', { title: 'X' })).resolves.toBe('updated');
    await controller.remove('l1');
    expect(service.remove).toHaveBeenCalledWith('l1');
  });

  it('delegates media routes', async () => {
    service.hlsPlaylist.mockResolvedValue('#EXTM3U');
    service.listMaterials.mockResolvedValue([]);
    media.reorderMaterials.mockResolvedValue([]);
    media.updateMaterial.mockResolvedValue({ id: 'mt1' });
    await expect(controller.hlsPlaylist(user, 'l1')).resolves.toBe('#EXTM3U');
    await controller.retryHls('l1');
    expect(media.retryHls).toHaveBeenCalledWith('l1');
    await expect(controller.listMaterials(user, 'l1')).resolves.toEqual([]);
    await expect(controller.reorderMaterials('l1', { material_ids: [] })).resolves.toEqual([]);
    await expect(controller.updateMaterial('mt1', { title: 'T' })).resolves.toEqual({ id: 'mt1' });
    await controller.removeMaterial('mt1');
    expect(media.removeMaterial).toHaveBeenCalledWith('mt1');
  });
});
