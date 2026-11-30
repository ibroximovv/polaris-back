import { Test } from '@nestjs/testing';
import { PushService } from './push.service';
import { PUSH_SENDER } from './push.types';

describe('PushService', () => {
  const sender = { name: 'fcm', send: jest.fn() };
  let service: PushService;

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [PushService, { provide: PUSH_SENDER, useValue: sender }],
    }).compile();
    service = moduleRef.get(PushService);
  });

  it('passes pushes to the sender', async () => {
    sender.send.mockResolvedValue({ invalidTokens: ['x'] });
    await expect(service.send(['x'], { title: 'T', body: 'B' })).resolves.toEqual({ invalidTokens: ['x'] });
  });

  it('skips empty lists and swallows sender errors', async () => {
    await expect(service.send([], { title: 'T', body: 'B' })).resolves.toEqual({ invalidTokens: [] });
    expect(sender.send).not.toHaveBeenCalled();
    sender.send.mockRejectedValue(new Error('down'));
    await expect(service.send(['x'], { title: 'T', body: 'B' })).resolves.toEqual({ invalidTokens: [] });
  });
});
