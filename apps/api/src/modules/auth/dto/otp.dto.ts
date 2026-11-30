import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';
import type { OtpSentResponse } from '@nestjs-template/types';
import { normalizePhone, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, PHONE_REGEX } from './register.dto';

const CODE_REGEX = /^\d{4,8}$/;
const trimCode = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value);

export class PhoneDto {
  @ApiProperty({ example: '+998901234567' })
  @Transform(({ value }) => normalizePhone(value))
  @IsString()
  @Matches(PHONE_REGEX, { message: 'phone must be a valid international phone number, e.g. +998901234567' })
  phone!: string;
}

export class VerifyPhoneDto {
  @ApiProperty({ example: '123456', description: 'Code from the SMS' })
  @Transform(trimCode)
  @IsString()
  @Matches(CODE_REGEX, { message: 'code must be 4-8 digits' })
  code!: string;
}

export class ResetPasswordDto extends PhoneDto {
  @ApiProperty({ example: '123456', description: 'Code from the SMS' })
  @Transform(trimCode)
  @IsString()
  @Matches(CODE_REGEX, { message: 'code must be 4-8 digits' })
  code!: string;

  @ApiProperty({ example: 'NewSecret123', minLength: PASSWORD_MIN_LENGTH, maxLength: PASSWORD_MAX_LENGTH })
  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH)
  @MaxLength(PASSWORD_MAX_LENGTH)
  new_password!: string;
}

export class OtpSentDto implements OtpSentResponse {
  @ApiProperty({ description: 'Seconds until the code expires' }) expires_in!: number;
  @ApiProperty({ description: 'Seconds until another code may be requested' }) resend_in!: number;
  @ApiPropertyOptional({ description: 'Only with SMS_PROVIDER=log outside production' }) debug_code?: string;
}
