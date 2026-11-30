import { Controller, Get, Query, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { DashboardStats } from '@nestjs-template/types';
import { BEARER_AUTH } from '../../swagger/swagger.setup';
import { Roles } from '../auth/decorators/roles.decorator';
import { StudentsExportQueryDto } from './dto/report-query.dto';
import { ReportsService } from './reports.service';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

@ApiTags('reports')
@ApiBearerAuth(BEARER_AUTH)
@Roles('ADMIN')
@Controller()
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('dashboard')
  @ApiOperation({ summary: 'Admin: dashboard figures (students, learning, assignments, certificates, registrations)' })
  @ApiOkResponse({ description: 'DashboardStats' })
  dashboard(): Promise<DashboardStats> {
    return this.reportsService.dashboard();
  }

  @Get('students.xlsx')
  @ApiOperation({ summary: 'Admin: students as Excel; with course_id adds progress, scores and certificate status' })
  @ApiProduces(XLSX)
  async exportStudents(@Query() query: StudentsExportQueryDto): Promise<StreamableFile> {
    const file = await this.reportsService.exportStudents(query.course_id);
    return new StreamableFile(file.buffer, {
      type: XLSX,
      disposition: `attachment; filename="${file.file_name}"`,
      length: file.buffer.length,
    });
  }
}
