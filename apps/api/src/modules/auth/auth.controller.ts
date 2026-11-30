import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTooManyRequestsResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { AuthResponse, AuthTokens, OtpSentResponse, User } from '@nestjs-template/types';
import { AuthThrottle } from '../../security/rate-limit';
import { BEARER_AUTH } from '../../swagger/swagger.setup';
import { AuthService } from './auth.service';
import type { AuthUser } from './auth.types';
import { CurrentUser } from './decorators/current-user.decorator';
import { Public } from './decorators/public.decorator';
import { AuthResponseDto, AuthTokensDto } from './dto/auth-response.dto';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { OtpSentDto, PhoneDto, ResetPasswordDto, VerifyPhoneDto } from './dto/otp.dto';
import { RegisterDto } from './dto/register.dto';
import { UserDto } from '../users/dto/user.dto';

@ApiTags('auth')
@AuthThrottle()
@Controller()
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('register')
  @ApiOperation({ summary: 'Register with phone and password; returns tokens right away' })
  @ApiCreatedResponse({ type: AuthResponseDto })
  @ApiBadRequestResponse()
  @ApiConflictResponse({ description: 'Phone or email is already registered' })
  register(@Body() dto: RegisterDto): Promise<AuthResponse> {
    return this.authService.register(dto);
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Sign in with phone and password' })
  @ApiOkResponse({ type: AuthResponseDto })
  @ApiUnauthorizedResponse({ description: 'Invalid phone or password' })
  @ApiForbiddenResponse({ description: 'Account is disabled' })
  login(@Body() dto: LoginDto): Promise<AuthResponse> {
    return this.authService.login(dto);
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Exchange a refresh token for a new token pair (rotation)' })
  @ApiOkResponse({ type: AuthTokensDto })
  @ApiUnauthorizedResponse()
  refresh(@Body() dto: RefreshTokenDto): Promise<AuthTokens> {
    return this.authService.refresh(dto.refresh_token);
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth(BEARER_AUTH)
  @ApiOperation({ summary: 'Revoke the refresh token of the signed-in user' })
  @ApiNoContentResponse()
  @ApiUnauthorizedResponse()
  logout(@CurrentUser() user: AuthUser): Promise<void> {
    return this.authService.logout(user.id);
  }

  @Public()
  @Post('password/forgot')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Password reset, step 1: send an SMS code (same answer for unknown phones)' })
  @ApiOkResponse({ type: OtpSentDto })
  @ApiTooManyRequestsResponse({ description: 'A code was sent less than OTP_RESEND_INTERVAL ago' })
  @ApiServiceUnavailableResponse({ description: 'SMS could not be sent' })
  forgotPassword(@Body() dto: PhoneDto): Promise<OtpSentResponse> {
    return this.authService.forgotPassword(dto.phone);
  }

  @Public()
  @Post('password/reset')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Password reset, step 2: code + new password; signs out every session' })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ description: 'Invalid or expired code' })
  resetPassword(@Body() dto: ResetPasswordDto): Promise<void> {
    return this.authService.resetPassword(dto);
  }

  @Post('phone/send-code')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth(BEARER_AUTH)
  @ApiOperation({ summary: "Send an SMS code to confirm the signed-in user's phone" })
  @ApiOkResponse({ type: OtpSentDto })
  @ApiConflictResponse({ description: 'Phone is already verified' })
  @ApiTooManyRequestsResponse()
  @ApiServiceUnavailableResponse()
  sendPhoneCode(@CurrentUser() user: AuthUser): Promise<OtpSentResponse> {
    return this.authService.sendPhoneCode(user.id);
  }

  @Post('phone/verify')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth(BEARER_AUTH)
  @ApiOperation({ summary: "Confirm the signed-in user's phone with the SMS code" })
  @ApiOkResponse({ type: UserDto })
  @ApiBadRequestResponse({ description: 'Invalid or expired code' })
  verifyPhone(@CurrentUser() user: AuthUser, @Body() dto: VerifyPhoneDto): Promise<User> {
    return this.authService.verifyPhone(user.id, dto.code);
  }
}
