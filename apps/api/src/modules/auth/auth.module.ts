import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { SmsModule } from '../../sms/sms.module';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { OtpService } from './otp.service';

@Module({
  // Secrets and lifetimes are passed per call (access vs refresh), so no global JwtModule options.
  imports: [UsersModule, SmsModule, JwtModule.register({})],
  controllers: [AuthController],
  // Global guards run in registration order: authenticate first, then check roles.
  providers: [
    AuthService,
    OtpService,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AuthModule {}
