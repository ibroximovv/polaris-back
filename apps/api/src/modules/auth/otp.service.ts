import { BadRequestException, HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import type { OtpPurpose, OtpSentResponse } from '@nestjs-template/types';
import * as argon2 from 'argon2';
import { randomInt } from 'node:crypto';
import { envs } from '../../config/envs';
import { PrismaService } from '../../prisma/prisma.service';
import { SmsService } from '../../sms/sms.service';

export const INVALID_CODE = 'Invalid or expired code';

/** Generates a numeric code of `length` digits (leading zeros allowed). */
export function generateOtpCode(length: number): string {
  return randomInt(0, 10 ** length)
    .toString()
    .padStart(length, '0');
}

/**
 * One-time SMS codes. Only the argon2 hash is stored; a new code replaces older ones
 * for the same phone and purpose, and a code works once.
 */
@Injectable()
export class OtpService {
  private readonly logger = new Logger(OtpService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly smsService: SmsService,
  ) {}

  /** Sends a new code. 429 when the previous one was sent less than OTP_RESEND_INTERVAL ago. */
  async send(phone: string, purpose: OtpPurpose): Promise<OtpSentResponse> {
    const now = Date.now();
    const last = await this.prisma.otpCode.findFirst({
      where: { phone, purpose },
      orderBy: { created_at: 'desc' },
      select: { created_at: true },
    });
    if (last) {
      const waitSeconds = Math.ceil((last.created_at.getTime() + envs.OTP_RESEND_INTERVAL * 1000 - now) / 1000);
      if (waitSeconds > 0) {
        throw new HttpException(
          { message: `Please wait ${waitSeconds} seconds before requesting a new code`, retry_after: waitSeconds },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    const code = generateOtpCode(envs.OTP_LENGTH);
    await this.prisma.otpCode.deleteMany({ where: { phone, purpose } });
    const record = await this.prisma.otpCode.create({
      data: {
        phone,
        purpose,
        code_hash: await argon2.hash(code),
        expires_at: new Date(now + envs.OTP_TTL * 1000),
      },
    });

    try {
      await this.smsService.sendOtp(phone, code);
    } catch (error) {
      // Not delivered: drop it so the user may retry right away.
      await this.prisma.otpCode.delete({ where: { id: record.id } }).catch(() => undefined);
      throw error;
    }
    this.logger.log(`OTP ${purpose} sent`);

    return {
      expires_in: envs.OTP_TTL,
      resend_in: envs.OTP_RESEND_INTERVAL,
      ...(this.smsService.isDryRun && !envs.isProduction ? { debug_code: code } : {}),
    };
  }

  /** Checks and consumes the latest code. Wrong guesses count towards OTP_MAX_ATTEMPTS. */
  async verify(phone: string, purpose: OtpPurpose, code: string): Promise<void> {
    const otp = await this.prisma.otpCode.findFirst({
      where: { phone, purpose, consumed_at: null, expires_at: { gt: new Date() } },
      orderBy: { created_at: 'desc' },
    });
    if (!otp || otp.attempts >= envs.OTP_MAX_ATTEMPTS) throw new BadRequestException(INVALID_CODE);

    if (!(await argon2.verify(otp.code_hash, code))) {
      await this.prisma.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
      throw new BadRequestException(INVALID_CODE);
    }

    // Guarded update: two parallel requests with the same code cannot both succeed.
    const { count } = await this.prisma.otpCode.updateMany({
      where: { id: otp.id, consumed_at: null },
      data: { consumed_at: new Date() },
    });
    if (count === 0) throw new BadRequestException(INVALID_CODE);
  }
}
