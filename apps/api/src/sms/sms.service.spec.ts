import { ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { SmsService } from './sms.service';
import { SMS_SENDER, SmsDeliveryError } from './sms.types';

describe('SmsService', () => {
  const sender = { name: 'eskiz', send: jest.fn() };
  let service: SmsService;

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [SmsService, { provide: SMS_SENDER, useValue: sender }],
    }).compile();
    service = moduleRef.get(SmsService);
  });

  it('sendOtp fills the template with the code', async () => {
    await service.sendOtp('+998901234567', '123456');
    expect(sender.send).toHaveBeenCalledWith('+998901234567', 'Polaris: tasdiqlash kodi 123456');
  });

  it('turns delivery errors into 503', async () => {
    sender.send.mockRejectedValue(new SmsDeliveryError('down'));
    await expect(service.send('+998901234567', 'hi')).rejects.toThrow(ServiceUnavailableException);
  });

  it('reports dry run only for the log sender', () => {
    expect(service.isDryRun).toBe(false);
  });
});
