import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { type AuditLog, type UserRole, USER_ROLES } from '@nestjs-template/types';

class AuditActorDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() full_name!: string;
  @ApiProperty() phone!: string;
}

export class AuditLogDto implements AuditLog {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiPropertyOptional({ type: AuditActorDto, nullable: true }) actor!: AuditActorDto | null;
  @ApiProperty({ enum: USER_ROLES }) actor_role!: UserRole;
  @ApiProperty({ example: 'PATCH /api/v1/courses/:id' }) action!: string;
  @ApiProperty({ example: 'courses' }) entity!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) entity_id!: string | null;
  @ApiPropertyOptional({ type: Object, nullable: true }) changes!: unknown;
  @ApiProperty() status_code!: number;
  @ApiPropertyOptional({ type: String, nullable: true }) ip!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) user_agent!: string | null;
  @ApiProperty({ format: 'date-time' }) created_at!: string;
}
