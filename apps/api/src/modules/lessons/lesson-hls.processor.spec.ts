import type { Job } from 'bullmq';
import { LessonHlsProcessor } from './lesson-hls.processor';
import type { LessonHlsService } from './lesson-hls.service';

describe('LessonHlsProcessor', () => {
  const hls = { transcode: jest.fn().mockResolvedValue({ status: 'ready' }) };
  const processor = new LessonHlsProcessor(hls as unknown as LessonHlsService);
  const job = (name: string) => ({ name, data: { video_id: 'v1', upload_id: 'u1' }, queueName: 'media', attemptsMade: 0 }) as Job;

  it('transcodes', async () => {
    await expect(processor.process(job('hls-transcode'))).resolves.toEqual({ status: 'ready' });
    expect(hls.transcode).toHaveBeenCalledWith({ video_id: 'v1', upload_id: 'u1' });
  });

  it('rejects unknown jobs', async () => {
    await expect(processor.process(job('x'))).rejects.toThrow(/Unknown media job/);
  });
});
