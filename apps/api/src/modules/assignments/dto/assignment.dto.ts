import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { SubmissionStatus } from '@nestjs-template/types';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

const LANGUAGE = /^[a-z]{2}$/;
const FEEDBACK_KINDS = ['GRAMMAR', 'VOCABULARY', 'SPEAKING', 'OTHER'] as const;
const SUBMISSION_STATUSES: SubmissionStatus[] = ['UPLOADED', 'PROCESSING', 'READY', 'REVIEWED', 'FAILED'];

export class UpsertAssignmentDto {
  @ApiProperty({ example: 'Registon bo\'ylab 3 daqiqalik ekskursiya' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title!: string;

  @ApiProperty({ description: 'Markdown' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(20000)
  instructions!: string;

  @ApiPropertyOptional({ type: [String], example: ['en', 'it', 'fr'], description: 'ISO 639-1; empty = any language' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @Transform(({ value }) => (Array.isArray(value) ? value.map((item) => String(item).toLowerCase()) : value))
  @Matches(LANGUAGE, { each: true, message: 'languages must be ISO 639-1 codes like en, it, fr' })
  languages?: string[];

  @ApiPropertyOptional({ default: 300, description: 'Longest accepted video, seconds' })
  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(3600)
  max_duration_seconds?: number;

  @ApiPropertyOptional({ type: Number, nullable: true, default: 3, description: 'null = unlimited' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  max_attempts?: number | null;

  @ApiPropertyOptional({ default: 100 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  max_points?: number;
}

export class CreateSubmissionDto {
  @ApiProperty({ format: 'uuid', description: 'A READY video upload of yours (POST /uploads/multipart)' })
  @IsUUID()
  upload_id!: string;

  @ApiProperty({ example: 'en', description: 'Speech language, ISO 639-1' })
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @Matches(LANGUAGE, { message: 'language must be an ISO 639-1 code like en' })
  language!: string;
}

export class SubmissionQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: SUBMISSION_STATUSES, description: 'READY = waiting for review' })
  @IsOptional()
  @IsIn(SUBMISSION_STATUSES)
  status?: SubmissionStatus;

  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() assignment_id?: string;
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() course_id?: string;
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() user_id?: string;
}

export class ReviewSubmissionDto {
  @ApiProperty({ description: '0..assignment.max_points' })
  @IsInt()
  @Min(0)
  score!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  comment?: string;
}

export class FeedbackItemDto {
  @ApiProperty({ enum: FEEDBACK_KINDS })
  @IsIn(FEEDBACK_KINDS)
  kind!: (typeof FEEDBACK_KINDS)[number];

  @ApiPropertyOptional({ description: 'Seconds into the video' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  start_seconds?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  end_seconds?: number;

  @ApiPropertyOptional({ description: 'What was said' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  original?: string;

  @ApiPropertyOptional({ description: 'Corrected version' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  suggestion?: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(5000)
  comment!: string;
}
