import { Test } from '@nestjs/testing';
import { UploadsMultipartController } from './uploads-multipart.controller';
import { UploadsService } from './uploads.service';

describe('UploadsMultipartController', () => {
  const service = {
    createMultipart: jest.fn(),
    signParts: jest.fn(),
    listParts: jest.fn(),
    completeMultipart: jest.fn(),
    abortMultipart: jest.fn(),
  };
  const user = { id: 'u1', role: 'USER' as const };
  let controller: UploadsMultipartController;

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      controllers: [UploadsMultipartController],
      providers: [{ provide: UploadsService, useValue: service }],
    }).compile();
    controller = moduleRef.get(UploadsMultipartController);
  });

  it('delegates every route with the signed-in user', async () => {
    service.createMultipart.mockResolvedValue('created');
    service.signParts.mockResolvedValue(['url']);
    service.listParts.mockResolvedValue([]);
    service.completeMultipart.mockResolvedValue('done');
    const dto = { file_name: 'a.mp4', mime_type: 'video/mp4', size: 10 };
    await expect(controller.create(user, dto)).resolves.toBe('created');
    await expect(controller.signParts(user, 'mp1', { part_numbers: [1] })).resolves.toEqual(['url']);
    expect(service.signParts).toHaveBeenCalledWith(user, 'mp1', [1]);
    await expect(controller.listParts(user, 'mp1')).resolves.toEqual([]);
    await expect(controller.complete(user, 'mp1', { parts: [{ part_number: 1, etag: 'e' }] })).resolves.toBe('done');
    await controller.abort(user, 'mp1');
    expect(service.abortMultipart).toHaveBeenCalledWith(user, 'mp1');
  });
});
