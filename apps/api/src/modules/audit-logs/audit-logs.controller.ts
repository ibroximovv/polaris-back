import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuditLog, PaginatedResponse } from '@nestjs-template/types';
import { ApiPaginatedResponse } from '../../common/dto/paginated-response.dto';
import { BEARER_AUTH } from '../../swagger/swagger.setup';
import { Roles } from '../auth/decorators/roles.decorator';
import { AuditLogsService } from './audit-logs.service';
import { AuditLogQueryDto } from './dto/audit-log-query.dto';
import { AuditLogDto } from './dto/audit-log-response.dto';

@ApiTags('audit-logs')
@ApiBearerAuth(BEARER_AUTH)
@Roles('SUPER_ADMIN')
@Controller()
export class AuditLogsController {
  constructor(private readonly auditLogsService: AuditLogsService) {}

  @Get()
  @ApiOperation({ summary: 'Super admin: who changed what (filters: actor_id, entity, entity_id, from, to; search in action)' })
  @ApiPaginatedResponse(AuditLogDto)
  findAll(@Query() query: AuditLogQueryDto): Promise<PaginatedResponse<AuditLog>> {
    return this.auditLogsService.findAll(query);
  }
}
