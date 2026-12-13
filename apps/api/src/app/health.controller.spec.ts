import { Test } from '@nestjs/testing';
import { StorageService } from '../storage/storage.service';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  const storage = { isHealthy: jest.fn() };
  let controller: HealthController;

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [{ provide: StorageService, useValue: storage }],
    }).compile();
    controller = moduleRef.get(HealthController);
  });

  it('reports the API up with storage up', async () => {
    storage.isHealthy.mockResolvedValue(true);
    await expect(controller.check()).resolves.toMatchObject({ status: 'ok', storage: 'up' });
  });

  it('keeps status ok but shows storage down', async () => {
    storage.isHealthy.mockResolvedValue(false);
    await expect(controller.check()).resolves.toMatchObject({ status: 'ok', storage: 'down' });
  });
});
