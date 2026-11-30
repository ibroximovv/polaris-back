import type { Job } from 'bullmq';
import { BaseProcessor, JobProcessor } from '../../jobs/base.processor';
import { QUEUES } from '../../jobs/queues';
import { MAINTENANCE_JOBS, type MaintenanceReport, MaintenanceService } from './maintenance.service';

@JobProcessor(QUEUES.MAINTENANCE, { concurrency: 1 })
export class MaintenanceProcessor extends BaseProcessor<unknown, MaintenanceReport> {
  constructor(private readonly maintenance: MaintenanceService) {
    super();
  }

  protected async handle(job: Job<unknown, MaintenanceReport>): Promise<MaintenanceReport> {
    if (job.name === MAINTENANCE_JOBS.DAILY) return this.maintenance.runDaily();
    throw new Error(`Unknown maintenance job "${job.name}"`);
  }
}
