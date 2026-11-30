import type { Job } from 'bullmq';
import { MaintenanceProcessor } from './maintenance.processor';
import type { MaintenanceService } from './maintenance.service';

describe('MaintenanceProcessor', () => {
  const maintenance = { runDaily: jest.fn().mockResolvedValue({ expired_otp_codes: 0 }) };
  const processor = new MaintenanceProcessor(maintenance as unknown as MaintenanceService);
  const job = (name: string) => ({ name, queueName: 'maintenance', id: '1', attemptsMade: 0 }) as Job;

  it('runs the daily job', async () => {
    await expect(processor.process(job('daily'))).resolves.toEqual({ expired_otp_codes: 0 });
  });

  it('rejects unknown jobs', async () => {
    await expect(processor.process(job('other'))).rejects.toThrow(/Unknown maintenance job/);
  });
});
