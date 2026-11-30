import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  type AppNotification,
  NOTIFICATION_TYPES,
  type NotificationType,
  PUSH_PLATFORMS,
  type PushPlatform,
  type UnreadCount,
} from '@nestjs-template/types';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { toBoolean } from '../../users/dto/user-query.dto';

export class NotificationDto implements AppNotification {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: NOTIFICATION_TYPES }) type!: NotificationType;
  @ApiProperty() title!: string;
  @ApiProperty() body!: string;
  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } }) data!: Record<string, string>;
  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true }) read_at!: string | null;
  @ApiProperty({ format: 'date-time' }) created_at!: string;
}

export class UnreadCountDto implements UnreadCount {
  @ApiProperty() unread!: number;
}

export class NotificationQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ type: Boolean, description: 'true = only unread' })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  unread?: boolean;
}

export class RegisterDeviceDto {
  @ApiProperty({ description: 'FCM registration token of this browser/app' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(4096)
  token!: string;

  @ApiProperty({ enum: PUSH_PLATFORMS })
  @IsIn(PUSH_PLATFORMS)
  platform!: PushPlatform;
}

export class RemoveDeviceDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(4096)
  token!: string;
}

export class SendNotificationDto {
  @ApiProperty({ example: 'Dars jadvali o\'zgardi' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  body!: string;

  @ApiPropertyOptional({ type: [String], format: 'uuid', description: 'Recipients; omit to send to every active student' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(1000)
  @IsUUID('all', { each: true })
  user_ids?: string[];
}
