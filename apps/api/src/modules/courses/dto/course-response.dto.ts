import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type {
  Course,
  CourseDetail,
  CourseModuleOutline,
  LessonOutline,
  PublicCourseDetail,
  PublicCourseModule,
} from '@nestjs-template/types';
import { TestSummaryDto } from '../../lessons/dto/lesson-response.dto';
import { InstallmentOptionDto } from '../../payments/dto/payment.dto';
import { MediaFileDto } from '../../course-modules/dto/course-module-response.dto';

export class CourseDto implements Course {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) slug!: string | null;
  @ApiProperty() title!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) subtitle!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) description!: string | null;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Cover to show: the signed link of the uploaded cover, otherwise the external link',
  })
  cover_url!: string | null;
  @ApiPropertyOptional({ type: MediaFileDto, nullable: true, description: 'Uploaded cover image (cover_upload_id)' })
  cover!: MediaFileDto | null;
  @ApiProperty({
    example: 1500000,
    description: "Price in UZS (so'm); 0 = free",
  })
  price!: number;
  @ApiProperty({ type: [String] }) learning_outcomes!: string[];
  @ApiProperty({ description: 'Share of tests in the final score, percent' })
  test_weight!: number;
  @ApiProperty({ description: 'Final score needed for a certificate, 0-100' })
  certificate_min_score!: number;
  @ApiProperty({ type: [Number], description: 'Month counts the price may be split into; empty = full payment only' })
  installment_months!: number[];
  @ApiProperty() is_published!: boolean;
  @ApiProperty({ format: 'date-time' }) created_at!: string;
  @ApiProperty({ format: 'date-time' }) updated_at!: string;
}

export class LessonOutlineDto implements LessonOutline {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() title!: string;
  @ApiProperty() position!: number;
  @ApiProperty() has_video!: boolean;
  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    description: 'Tracked video length, seconds',
  })
  video_duration!: number | null;
  @ApiProperty() has_test!: boolean;
}

export class CourseModuleOutlineDto implements CourseModuleOutline {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) course_id!: string;
  @ApiProperty() title!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) description!: string | null;
  @ApiPropertyOptional({ type: MediaFileDto, nullable: true })
  image!: MediaFileDto | null;
  @ApiProperty({ type: [MediaFileDto] }) files!: MediaFileDto[];
  @ApiProperty() position!: number;
  @ApiProperty({ format: 'date-time' }) created_at!: string;
  @ApiProperty({ format: 'date-time' }) updated_at!: string;
  @ApiProperty({ type: [LessonOutlineDto] }) lessons!: LessonOutlineDto[];
  @ApiPropertyOptional({
    type: TestSummaryDto,
    nullable: true,
    description: "The module's final test",
  })
  test!: TestSummaryDto | null;
}

export class CourseDetailDto extends CourseDto implements CourseDetail {
  @ApiProperty({ type: [CourseModuleOutlineDto] })
  modules!: CourseModuleOutlineDto[];
}

export class PublicCourseModuleDto implements PublicCourseModule {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() title!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) description!: string | null;
  @ApiPropertyOptional({ type: MediaFileDto, nullable: true })
  image!: MediaFileDto | null;
  @ApiProperty() position!: number;
  @ApiProperty() lessons_count!: number;
  @ApiProperty({ type: [LessonOutlineDto] }) lessons!: LessonOutlineDto[];
  @ApiProperty({ description: 'The module ends with a final test' })
  has_test!: boolean;
}

export class PublicCourseDetailDto extends CourseDto implements PublicCourseDetail {
  @ApiProperty() modules_count!: number;
  @ApiProperty() lessons_count!: number;
  @ApiProperty({ description: 'Sum of lesson video durations, seconds' })
  total_video_seconds!: number;
  @ApiProperty({ type: [InstallmentOptionDto], description: 'Payment in parts (price block)' })
  installment_options!: InstallmentOptionDto[];
  @ApiProperty({ type: [PublicCourseModuleDto] })
  modules!: PublicCourseModuleDto[];
}
