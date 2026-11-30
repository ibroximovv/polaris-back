import { Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { BEARER_AUTH } from '../../swagger/swagger.setup';
import { Roles } from '../auth/decorators/roles.decorator';
import { MaintenanceService } from './maintenance.service';

@ApiTags('maintenance')
@ApiBearerAuth(BEARER_AUTH)
@Roles('SUPER_ADMIN')
@Controller()
export class MaintenanceController {
  constructor(private readonly maintenance: MaintenanceService) {}

  @Post('run')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Super admin: queue the daily maintenance now (cleanup + certificate sweep)' })
  run(): Promise<{ job_id: string | null }> {
    return this.maintenance.enqueueNow();
  }
}
