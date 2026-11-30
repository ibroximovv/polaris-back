import type { Job } from 'bullmq';
import { AssignmentsProcessor } from './assignments.processor';
import type { AssignmentsService } from './assignments.service';

describe('AssignmentsProcessor', () => {
  const assignments = { check: jest.fn().mockResolvedValue({ status: 'ready' }) };
  const processor = new AssignmentsProcessor(assignments as unknown as AssignmentsService);
  const job = (name: string) => ({ name, data: { submission_id: 's1' }, queueName: 'submissions', attemptsMade: 0 }) as Job;

  it('checks submissions', async () => {
    await expect(processor.process(job('check'))).resolves.toEqual({ status: 'ready' });
    expect(assignments.check).toHaveBeenCalledWith('s1');
  });

  it('rejects unknown jobs', async () => {
    await expect(processor.process(job('x'))).rejects.toThrow(/Unknown submissions job/);
  });
});
