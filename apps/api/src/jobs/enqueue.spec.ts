import type { Queue } from 'bullmq';
import { addJob } from './enqueue';

describe('addJob', () => {
  it('returns the job id', async () => {
    const queue = { add: jest.fn().mockResolvedValue({ id: '5' }) } as unknown as Queue<{ a: number }>;
    await expect(addJob(queue, 'x', { a: 1 })).resolves.toEqual({ id: '5' });
  });

  it('fails fast when Redis does not answer', async () => {
    const queue = { add: jest.fn(() => new Promise(() => undefined)) } as unknown as Queue<{ a: number }>;
    await expect(addJob(queue, 'x', { a: 1 }, undefined, 20)).rejects.toThrow(/did not answer/);
  });
});
