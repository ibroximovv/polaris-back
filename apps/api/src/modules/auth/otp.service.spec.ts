import { BadRequestException, HttpException, HttpStatus, ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as argon2 from 'argon2';
import { envs } from '../../config/envs';
import { PrismaService } from '../../prisma/prisma.service';
import { SmsService } from '../../sms/sms.service';
import { generateOtpCode, OtpService } from './otp.service';

jest.mock('argon2', () => ({ hash: jest.fn(), verify: jest.fn() }));
const hash = argon2.hash as jest.MockedFunction<typeof argon2.hash>;
const verify = argon2.verify as jest.MockedFunction<typeof argon2.verify>;

const phone = '+998901234567';

describe('generateOtpCode', () => {
  it('returns digits of the requested length', () => {
    for (let i = 0; i < 50; i++) expect(generateOtpCode(6)).toMatch(/^\d{6}$/);
  });
});

describe('OtpService', () => {
  const prisma = {
    otpCode: {
      findFirst: jest.fn(),
      deleteMany: jest.fn(),
      create: jest.fn(),
      delete: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
  };
  const sms = { sendOtp: jest.fn(), isDryRun: true };
  let service: OtpService;

  beforeEach(async () => {
    jest.resetAllMocks();
    sms.isDryRun = true;
    hash.mockResolvedValue('code-hash');
    prisma.otpCode.create.mockResolvedValue({ id: 'o1' });
    prisma.otpCode.delete.mockResolvedValue({});
    const moduleRef = await Test.createTestingModule({
      providers: [OtpService, { provide: PrismaService, useValue: prisma }, { provide: SmsService, useValue: sms }],
    }).compile();
    service = moduleRef.get(OtpService);
  });

  describe('send', () => {
    it('replaces older codes, stores the hash and sends the SMS', async () => {
      prisma.otpCode.findFirst.mockResolvedValue(null);
      const result = await service.send(phone, 'RESET_PASSWORD');

      expect(prisma.otpCode.deleteMany).toHaveBeenCalledWith({ where: { phone, purpose: 'RESET_PASSWORD' } });
      const data = prisma.otpCode.create.mock.calls[0][0].data;
      expect(data).toMatchObject({ phone, purpose: 'RESET_PASSWORD', code_hash: 'code-hash' });
      expect(data.expires_at.getTime()).toBeGreaterThan(Date.now());
      const code = sms.sendOtp.mock.calls[0][1];
      expect(code).toHaveLength(envs.OTP_LENGTH);
      expect(hash).toHaveBeenCalledWith(code);
      // NODE_ENV=test and log sender: the code is returned for testing.
      expect(result).toEqual({ expires_in: envs.OTP_TTL, resend_in: envs.OTP_RESEND_INTERVAL, debug_code: code });
    });

    it('does not return the code when real SMS is used', async () => {
      sms.isDryRun = false;
      prisma.otpCode.findFirst.mockResolvedValue(null);
      await expect(service.send(phone, 'VERIFY_PHONE')).resolves.not.toHaveProperty('debug_code');
    });

    it('refuses a new code before the resend interval', async () => {
      prisma.otpCode.findFirst.mockResolvedValue({ created_at: new Date() });
      const error = await service.send(phone, 'VERIFY_PHONE').catch((e: unknown) => e);
      expect(error).toBeInstanceOf(HttpException);
      expect((error as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
      expect(sms.sendOtp).not.toHaveBeenCalled();
    });

    it('drops the code when the SMS fails', async () => {
      prisma.otpCode.findFirst.mockResolvedValue(null);
      sms.sendOtp.mockRejectedValue(new ServiceUnavailableException());
      await expect(service.send(phone, 'VERIFY_PHONE')).rejects.toThrow(ServiceUnavailableException);
      expect(prisma.otpCode.delete).toHaveBeenCalledWith({ where: { id: 'o1' } });
    });
  });

  describe('verify', () => {
    const otp = { id: 'o1', code_hash: 'code-hash', attempts: 0 };

    it('consumes a correct code', async () => {
      prisma.otpCode.findFirst.mockResolvedValue(otp);
      verify.mockResolvedValue(true);
      prisma.otpCode.updateMany.mockResolvedValue({ count: 1 });
      await service.verify(phone, 'VERIFY_PHONE', '123456');
      expect(prisma.otpCode.updateMany).toHaveBeenCalledWith({
        where: { id: 'o1', consumed_at: null },
        data: { consumed_at: expect.any(Date) },
      });
    });

    it('counts a wrong guess', async () => {
      prisma.otpCode.findFirst.mockResolvedValue(otp);
      verify.mockResolvedValue(false);
      await expect(service.verify(phone, 'VERIFY_PHONE', '000000')).rejects.toThrow(BadRequestException);
      expect(prisma.otpCode.update).toHaveBeenCalledWith({ where: { id: 'o1' }, data: { attempts: { increment: 1 } } });
    });

    it('rejects a missing, expired or exhausted code', async () => {
      prisma.otpCode.findFirst.mockResolvedValue(null);
      await expect(service.verify(phone, 'VERIFY_PHONE', '123456')).rejects.toThrow(BadRequestException);

      prisma.otpCode.findFirst.mockResolvedValue({ ...otp, attempts: envs.OTP_MAX_ATTEMPTS });
      await expect(service.verify(phone, 'VERIFY_PHONE', '123456')).rejects.toThrow(BadRequestException);
      expect(verify).not.toHaveBeenCalled();
    });

    it('rejects a code already used by a parallel request', async () => {
      prisma.otpCode.findFirst.mockResolvedValue(otp);
      verify.mockResolvedValue(true);
      prisma.otpCode.updateMany.mockResolvedValue({ count: 0 });
      await expect(service.verify(phone, 'VERIFY_PHONE', '123456')).rejects.toThrow(BadRequestException);
    });
  });
});
