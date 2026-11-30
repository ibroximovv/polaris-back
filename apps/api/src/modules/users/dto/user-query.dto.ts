import { ApiPropertyOptional } from '@nestjs/swagger';
import { type UserRole, USER_ROLES } from '@nestjs-template/types';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

/** "true"/"false" query strings -> boolean; anything else stays and fails validation. */
export const toBoolean = ({ value }: { value: unknown }): unknown =>
  value === 'true' || value === true ? true : value === 'false' || value === false ? false : value;

export class UserQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: USER_ROLES })
  @IsOptional()
  @IsIn(USER_ROLES)
  role?: UserRole;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  is_active?: boolean;

  @ApiPropertyOptional({ type: Boolean, description: 'Filter by confirmed phone' })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  phone_verified?: boolean;
}
