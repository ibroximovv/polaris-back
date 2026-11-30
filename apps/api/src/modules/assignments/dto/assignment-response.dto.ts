import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type {
  Assignment,
  AssignmentForStudent,
  FeedbackItem,
  FeedbackKind,
  FeedbackSource,
  Submission,
  SubmissionStatus,
} from '@nestjs-template/types';

export class AssignmentDto implements Assignment {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) module_id!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ description: 'Markdown' }) instructions!: string;
  @ApiProperty({ type: [String] }) languages!: string[];
  @ApiProperty() max_duration_seconds!: number;
  @ApiPropertyOptional({ type: Number, nullable: true }) max_attempts!: number | null;
  @ApiProperty() max_points!: number;
  @ApiProperty({ format: 'date-time' }) created_at!: string;
  @ApiProperty({ format: 'date-time' }) updated_at!: string;
}

export class AssignmentForStudentDto extends AssignmentDto implements AssignmentForStudent {
  @ApiProperty() attempts_used!: number;
  @ApiPropertyOptional({ type: Number, nullable: true }) attempts_left!: number | null;
  @ApiPropertyOptional({ type: Number, nullable: true }) best_score!: number | null;
}

export class FeedbackItemResponseDto implements FeedbackItem {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: ['GRAMMAR', 'VOCABULARY', 'SPEAKING', 'OTHER'] }) kind!: FeedbackKind;
  @ApiProperty({ enum: ['AI', 'STAFF'] }) source!: FeedbackSource;
  @ApiPropertyOptional({ type: Number, nullable: true }) start_seconds!: number | null;
  @ApiPropertyOptional({ type: Number, nullable: true }) end_seconds!: number | null;
  @ApiPropertyOptional({ type: String, nullable: true }) original!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) suggestion!: string | null;
  @ApiProperty() comment!: string;
  @ApiProperty({ format: 'date-time' }) created_at!: string;
}

class SubmissionUserDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() full_name!: string;
  @ApiProperty() phone!: string;
}

export class SubmissionDto implements Submission {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) assignment_id!: string;
  @ApiProperty({ type: SubmissionUserDto }) user!: SubmissionUserDto;
  @ApiProperty() language!: string;
  @ApiProperty({ enum: ['UPLOADED', 'PROCESSING', 'READY', 'REVIEWED', 'FAILED'] }) status!: SubmissionStatus;
  @ApiPropertyOptional({ type: Number, nullable: true }) duration_seconds!: number | null;
  @ApiPropertyOptional({ type: String, nullable: true }) error!: string | null;
  @ApiPropertyOptional({ type: Number, nullable: true }) score!: number | null;
  @ApiProperty() max_points!: number;
  @ApiPropertyOptional({ type: String, nullable: true }) review_comment!: string | null;
  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true }) reviewed_at!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) video_url!: string | null;
  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true }) video_url_expires_at!: string | null;
  @ApiProperty({ type: [FeedbackItemResponseDto] }) feedback!: FeedbackItemResponseDto[];
  @ApiProperty({ format: 'date-time' }) created_at!: string;
}
