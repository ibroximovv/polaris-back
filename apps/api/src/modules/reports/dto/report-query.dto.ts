import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

export class StudentsExportQueryDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Adds progress, scores and certificate columns of this course' })
  @IsOptional()
  @IsUUID()
  course_id?: string;
}
