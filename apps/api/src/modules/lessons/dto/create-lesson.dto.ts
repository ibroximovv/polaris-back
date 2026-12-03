import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { SetVideoDto } from './lesson-media.dto';

export class CreateLessonDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  module_id!: string;

  @ApiProperty({ example: 'Samarqand tarixi' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Written guide (markdown)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100000)
  content?: string | null;

  @ApiPropertyOptional({
    minimum: 0,
    default: 0,
    description: 'Order inside the module (ascending)',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  position?: number;

  @ApiPropertyOptional({
    type: SetVideoDto,
    nullable: true,
    description:
      'Lesson video: upload_id (a video from POST /uploads) or an external url. On update: replaces the video, null removes it',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => SetVideoDto)
  video?: SetVideoDto | null;

  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    description: 'Images: ids from POST /uploads, in display order. On update: the full new list ([] removes all)',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  image_upload_ids?: string[];

  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    description: 'Files (pdf, doc...): ids from POST /uploads, in display order. On update: the full new list',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  file_upload_ids?: string[];
}

/** A lesson cannot be moved to another module. */
export class UpdateLessonDto extends PartialType(OmitType(CreateLessonDto, ['module_id'] as const)) {}
