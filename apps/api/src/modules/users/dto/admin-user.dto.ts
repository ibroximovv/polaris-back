import { ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { type UserRole, USER_ROLES } from '@nestjs-template/types';
import { IsBoolean, IsIn, IsOptional } from 'class-validator';
import { RegisterDto } from '../../auth/dto/register.dto';

export class AdminCreateUserDto extends RegisterDto {
  @ApiPropertyOptional({ enum: USER_ROLES, default: 'USER', description: 'Only SUPER_ADMIN may create staff' })
  @IsOptional()
  @IsIn(USER_ROLES)
  role?: UserRole;
}

export class AdminUpdateUserDto extends PartialType(OmitType(AdminCreateUserDto, ['phone'] as const)) {
  @ApiPropertyOptional({ description: 'false blocks sign-in and signs out every session' })
  @IsOptional()
  @IsBoolean()
  is_active?: boolean;
}

