import { Test } from '@nestjs/testing';
import { ClickController } from './click.controller';
import { ClickErrorCode } from './click.constants';
import { ClickService } from './click.service';

describe('ClickController', () => {
  const service = { prepare: jest.fn(), complete: jest.fn() };
  let controller: ClickController;

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      controllers: [ClickController],
      providers: [{ provide: ClickService, useValue: service }],
    }).compile();
    controller = moduleRef.get(ClickController);
  });

  it('delegates Prepare and Complete', async () => {
    service.prepare.mockResolvedValue({ error: 0 });
    service.complete.mockResolvedValue({ error: 0 });
    await expect(controller.prepare({ click_trans_id: '1' })).resolves.toEqual({ error: 0 });
    await expect(controller.complete({ click_trans_id: '1' })).resolves.toEqual({ error: 0 });
  });

  it('answers an unexpected failure in Click format', async () => {
    service.complete.mockRejectedValue(new Error('db down'));
    await expect(controller.complete({ click_trans_id: '12', merchant_trans_id: 'o1' })).resolves.toEqual({
      click_trans_id: 12,
      merchant_trans_id: 'o1',
      error: ClickErrorCode.FAILED_TO_UPDATE,
      error_note: 'Failed to update user',
    });
  });
});
