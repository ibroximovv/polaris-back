import { Controller, Get } from '@nestjs/common';
import type { HealthResponse } from '@nestjs-template/types';
import { Public } from '../modules/auth/decorators/public.decorator';
import { StorageService } from '../storage/storage.service';

// Template endpoint: stays open after the global JwtAuthGuard.
@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly storage: StorageService) {}

  /** `status` stays "ok" while the API answers (the container healthcheck); `storage` shows MinIO. */
  @Get()
  async check(): Promise<HealthResponse> {
    const storageUp = await this.storage.isHealthy();
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      storage: storageUp ? 'up' : 'down',
    };
  }
}
