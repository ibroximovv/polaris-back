import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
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
} from 'class-validator';

export class CreateCourseModuleDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  course_id!: string;

  @ApiProperty({ example: '1-modul: Kirish' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  @ApiProperty({
    format: 'uuid',
    description: 'Cover image: id from POST /uploads (an image file)',
  })
  @IsUUID()
  image_upload_id!: string;

  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    description: 'Attached files: ids from POST /uploads (no videos), in display order. On update: the full new list',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  file_upload_ids?: string[];

  @ApiPropertyOptional({
    minimum: 0,
    default: 0,
    description: 'Order inside the course (ascending)',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  position?: number;
}

/** A module cannot be moved to another course. A new image_upload_id replaces the image. */
export class UpdateCourseModuleDto extends PartialType(OmitType(CreateCourseModuleDto, ['course_id'] as const)) {}
