import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { AuthResponse, AuthTokens, OtpSentResponse, User } from '@nestjs-template/types';
import * as argon2 from 'argon2';
import { randomUUID } from 'node:crypto';
import { envs } from '../../config/envs';
import { toUserResponse, type UserRecord, UsersService } from '../users/users.service';
import type { AccessTokenPayload, RefreshTokenPayload } from './auth.types';
import { INVALID_CODE, OtpService } from './otp.service';
import type { LoginDto } from './dto/login.dto';
import type { ResetPasswordDto } from './dto/otp.dto';
import type { RegisterDto } from './dto/register.dto';

const INVALID_CREDENTIALS = 'Invalid phone or password';
const INVALID_REFRESH_TOKEN = 'Invalid or expired refresh token';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly otpService: OtpService,
  ) {}

  /** Creates the account and signs the user in immediately. Phone confirmation is optional for now. */
  async register(dto: RegisterDto): Promise<AuthResponse> {
    if (await this.usersService.findByPhone(dto.phone)) {
      throw new ConflictException('Phone number is already registered');
    }
    if (dto.email && (await this.usersService.findByEmail(dto.email))) {
      throw new ConflictException('Email is already registered');
    }

    const user = await this.usersService.createRecord({
      full_name: dto.full_name,
      phone: dto.phone,
      email: dto.email ?? null,
      password: await argon2.hash(dto.password),
    });
    this.logger.log(`User ${user.id} registered`);
    return this.signIn(user);
  }

  async login(dto: LoginDto): Promise<AuthResponse> {
    const user = await this.usersService.findByPhone(dto.phone);
    if (!user || !(await argon2.verify(user.password, dto.password))) {
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }
    this.assertActive(user);
    return this.signIn(user);
  }

  /** Rotates the pair: the presented refresh token stops working once a new one is issued. */
  async refresh(refreshToken: string): Promise<AuthTokens> {
    const payload = await this.verifyRefreshToken(refreshToken);
    const user = await this.usersService.findByIdOrNull(payload.sub);
    if (!user?.refresh_token_hash || !(await argon2.verify(user.refresh_token_hash, refreshToken))) {
      throw new UnauthorizedException(INVALID_REFRESH_TOKEN);
    }
    this.assertActive(user);

    const tokens = await this.issueTokens(user);
    await this.usersService.updateRecord(user.id, { refresh_token_hash: await argon2.hash(tokens.refresh_token) });
    return tokens;
  }

  /** Revokes the user's refresh token. Access tokens stay valid until they expire. */
  async logout(userId: string): Promise<void> {
    await this.usersService.updateRecord(userId, { refresh_token_hash: null });
  }

  /**
   * Step 1 of password reset: SMS code to the phone. Unknown or disabled accounts get the same
   * response without an SMS, so the endpoint does not reveal which numbers are registered.
   */
  async forgotPassword(phone: string): Promise<OtpSentResponse> {
    const user = await this.usersService.findByPhone(phone);
    if (!user?.is_active) {
      this.logger.debug('Password reset requested for an unknown or disabled phone');
      return { expires_in: envs.OTP_TTL, resend_in: envs.OTP_RESEND_INTERVAL };
    }
    return this.otpService.send(phone, 'RESET_PASSWORD');
  }

  /** Step 2: checks the code, sets the new password and signs out every session. */
  async resetPassword(dto: ResetPasswordDto): Promise<void> {
    const user = await this.usersService.findByPhone(dto.phone);
    if (!user?.is_active) throw new BadRequestException(INVALID_CODE);
    await this.otpService.verify(dto.phone, 'RESET_PASSWORD', dto.code);
    await this.usersService.updateRecord(user.id, {
      password: await argon2.hash(dto.new_password),
      refresh_token_hash: null,
      // The code arrived on this phone, so the number is confirmed too.
      phone_verified_at: user.phone_verified_at ?? new Date(),
    });
    this.logger.log(`User ${user.id} reset the password`);
  }

  /** Sends a confirmation code to the signed-in user's phone. */
  async sendPhoneCode(userId: string): Promise<OtpSentResponse> {
    const user = await this.usersService.findRecordById(userId);
    if (user.phone_verified_at) throw new ConflictException('Phone is already verified');
    return this.otpService.send(user.phone, 'VERIFY_PHONE');
  }

  /** Confirms the signed-in user's phone with the SMS code. */
  async verifyPhone(userId: string, code: string): Promise<User> {
    const user = await this.usersService.findRecordById(userId);
    if (user.phone_verified_at) return toUserResponse(user);
    await this.otpService.verify(user.phone, 'VERIFY_PHONE', code);
    const updated = await this.usersService.updateRecord(user.id, { phone_verified_at: new Date() });
    this.logger.log(`User ${user.id} verified the phone`);
    return toUserResponse(updated);
  }

  private async signIn(user: UserRecord): Promise<AuthResponse> {
    const tokens = await this.issueTokens(user);
    const updated = await this.usersService.updateRecord(user.id, {
      refresh_token_hash: await argon2.hash(tokens.refresh_token),
      last_login_at: new Date(),
    });
    return { user: toUserResponse(updated), tokens };
  }

  private async issueTokens(user: UserRecord): Promise<AuthTokens> {
    const accessPayload: AccessTokenPayload = { sub: user.id, role: user.role, type: 'access' };
    const refreshPayload: RefreshTokenPayload = { sub: user.id, jti: randomUUID(), type: 'refresh' };
    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(accessPayload, {
        secret: envs.JWT_ACCESS_SECRET,
        expiresIn: envs.JWT_ACCESS_EXPIRES_IN,
      }),
      this.jwtService.signAsync(refreshPayload, {
        secret: envs.JWT_REFRESH_SECRET,
        expiresIn: envs.JWT_REFRESH_EXPIRES_IN,
      }),
    ]);
    return {
      access_token: accessToken,
      refresh_token: refreshToken,
      token_type: 'Bearer',
      expires_in: envs.JWT_ACCESS_EXPIRES_IN,
      refresh_expires_in: envs.JWT_REFRESH_EXPIRES_IN,
    };
  }

  private async verifyRefreshToken(token: string): Promise<RefreshTokenPayload> {
    let payload: RefreshTokenPayload;
    try {
      payload = await this.jwtService.verifyAsync<RefreshTokenPayload>(token, { secret: envs.JWT_REFRESH_SECRET });
    } catch {
      throw new UnauthorizedException(INVALID_REFRESH_TOKEN);
    }
    if (payload.type !== 'refresh' || typeof payload.sub !== 'string') {
      throw new UnauthorizedException(INVALID_REFRESH_TOKEN);
    }
    return payload;
  }

  private assertActive(user: UserRecord): void {
    if (!user.is_active) throw new ForbiddenException('Account is disabled');
  }
}
