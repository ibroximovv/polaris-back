import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { Certificate, CertificateProgress, CertificateStatus } from '@nestjs-template/types';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

const STATUSES: CertificateStatus[] = ['NOT_ELIGIBLE', 'ELIGIBLE', 'ISSUED'];

export class CertificateProgressDto implements CertificateProgress {
  @ApiProperty({ format: 'uuid' }) course_id!: string;
  @ApiProperty({ enum: STATUSES }) status!: CertificateStatus;
  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true }) certificate_id!: string | null;
  @ApiProperty() completed_modules!: number;
  @ApiProperty() total_modules!: number;
  @ApiProperty() test_score!: number;
  @ApiPropertyOptional({ type: Number, nullable: true }) assignment_score!: number | null;
  @ApiProperty() final_score!: number;
  @ApiProperty() test_weight!: number;
  @ApiProperty() min_score!: number;
  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true }) eligible_at!: string | null;
  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true }) issued_at!: string | null;
}

class CertificateCourseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() title!: string;
}

class CertificateUserDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() full_name!: string;
  @ApiProperty() phone!: string;
}

class CertificateIssuerDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() full_name!: string;
}

export class CertificateDto implements Certificate {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ type: CertificateCourseDto }) course!: CertificateCourseDto;
  @ApiProperty({ type: CertificateUserDto }) user!: CertificateUserDto;
  @ApiProperty({ enum: ['ELIGIBLE', 'ISSUED'] }) status!: 'ELIGIBLE' | 'ISSUED';
  @ApiProperty() final_score!: number;
  @ApiProperty() test_score!: number;
  @ApiPropertyOptional({ type: Number, nullable: true }) assignment_score!: number | null;
  @ApiProperty({ format: 'date-time' }) eligible_at!: string;
  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true }) issued_at!: string | null;
  @ApiPropertyOptional({ type: CertificateIssuerDto, nullable: true }) issued_by!: CertificateIssuerDto | null;
  @ApiPropertyOptional({ type: String, nullable: true }) note!: string | null;
}

export class CertificateQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  course_id?: string;

  @ApiPropertyOptional({ enum: ['ELIGIBLE', 'ISSUED'] })
  @IsOptional()
  @IsIn(['ELIGIBLE', 'ISSUED'])
  status?: 'ELIGIBLE' | 'ISSUED';
}

export class IssueCertificateDto {
  @ApiPropertyOptional({ description: 'E.g. who collected it, document number' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}
