import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { CourseModule, MediaFile } from '@nestjs-template/types';

export class MediaFileDto implements MediaFile {
  @ApiProperty({ format: 'uuid' }) upload_id!: string;
  @ApiProperty() file_name!: string;
  @ApiProperty() mime_type!: string;
  @ApiProperty({ description: 'Bytes' }) size!: number;
  @ApiProperty({ description: 'Signed link' }) url!: string;
  @ApiProperty({ format: 'date-time' }) url_expires_at!: string;
}

export class CourseModuleDto implements CourseModule {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) course_id!: string;
  @ApiProperty() title!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) description!: string | null;
  @ApiPropertyOptional({
    type: MediaFileDto,
    nullable: true,
    description: 'Cover image',
  })
  image!: MediaFileDto | null;
  @ApiProperty({
    type: [MediaFileDto],
    description: 'Attached files in display order',
  })
  files!: MediaFileDto[];
  @ApiProperty() position!: number;
  @ApiProperty({ format: 'date-time' }) created_at!: string;
  @ApiProperty({ format: 'date-time' }) updated_at!: string;
}
