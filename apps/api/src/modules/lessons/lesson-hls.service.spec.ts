import { getQueueToken } from '@nestjs/bullmq';
import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { QUEUES } from '../../jobs/queues';
import { FfmpegService } from '../../media/ffmpeg.service';
import { PrismaService } from '../../prisma/prisma.service';
import { StorageService } from '../../storage/storage.service';
import { makeUpload } from '../uploads/uploads.test-helpers';
import { hlsPrefix, LessonHlsService } from './lesson-hls.service';
import { makeVideo } from './lesson-media.test-helpers';

describe('LessonHlsService', () => {
  const queue = { add: jest.fn() };
  const prisma = { lessonVideo: { update: jest.fn(), updateMany: jest.fn(), findUnique: jest.fn() } };
  const storage = {
    downloadToFile: jest.fn(),
    uploadFile: jest.fn(),
    removePrefix: jest.fn(),
    readText: jest.fn(),
    getDownloadUrl: jest.fn(),
  };
  const ffmpeg = { createWorkDir: jest.fn(), cleanup: jest.fn(), probe: jest.fn(), transcodeHls: jest.fn() };
  let service: LessonHlsService;
  let workDir: string;

  beforeEach(async () => {
    jest.resetAllMocks();
    workDir = await mkdtemp(join(tmpdir(), 'hls-spec-'));
    ffmpeg.createWorkDir.mockResolvedValue(workDir);
    prisma.lessonVideo.updateMany.mockResolvedValue({ count: 1 });
    // The fake transcode writes a playlist and one segment like ffmpeg would.
    ffmpeg.transcodeHls.mockImplementation(async (_input: string, outDir: string) => {
      await writeFile(join(outDir, 'index.m3u8'), '#EXTM3U\nsegment_0000.ts\n');
      await writeFile(join(outDir, 'segment_0000.ts'), 'x');
    });
    const moduleRef = await Test.createTestingModule({
      providers: [
        LessonHlsService,
        { provide: getQueueToken(QUEUES.MEDIA), useValue: queue },
        { provide: PrismaService, useValue: prisma },
        { provide: StorageService, useValue: storage },
        { provide: FfmpegService, useValue: ffmpeg },
      ],
    }).compile();
    service = moduleRef.get(LessonHlsService);
  });

  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  describe('enqueue', () => {
    it('marks the video pending and queues a job', async () => {
      await service.enqueue('v1', 'up1');
      expect(prisma.lessonVideo.update).toHaveBeenCalledWith({ where: { id: 'v1' }, data: { hls_status: 'PENDING', hls_error: null } });
      expect(queue.add).toHaveBeenCalledWith('hls-transcode', { video_id: 'v1', upload_id: 'up1' }, expect.any(Object));
    });

    it('marks FAILED when the queue is unreachable', async () => {
      queue.add.mockRejectedValue(new Error('ECONNREFUSED'));
      await service.enqueue('v1', 'up1');
      expect(prisma.lessonVideo.update).toHaveBeenLastCalledWith({
        where: { id: 'v1' },
        data: { hls_status: 'FAILED', hls_error: expect.stringContaining('ECONNREFUSED') },
      });
    });
  });

  it('retry needs an uploaded video', async () => {
    prisma.lessonVideo.findUnique.mockResolvedValue(null);
    await expect(service.retry('l1')).rejects.toThrow(NotFoundException);
    prisma.lessonVideo.findUnique.mockResolvedValue(makeVideo());
    await service.retry('l1');
    expect(queue.add).toHaveBeenCalled();
  });

  describe('transcode', () => {
    const video = makeVideo({ duration: null, upload: makeUpload({ id: 'up1', object_key: 'uploads/2026/01/a.mp4' }) });

    it('transcodes, uploads the files and switches to READY', async () => {
      prisma.lessonVideo.findUnique.mockResolvedValueOnce(video).mockResolvedValueOnce({ upload_id: 'up1' });
      ffmpeg.probe.mockResolvedValue({ has_video: true, has_audio: true, duration: 125 });

      await expect(service.transcode({ video_id: 'v1', upload_id: 'up1' })).resolves.toEqual({ status: 'ready' });
      expect(storage.downloadToFile).toHaveBeenCalledWith('uploads/2026/01/a.mp4', join(workDir, 'source'));
      const keys = storage.uploadFile.mock.calls.map(([key]) => key).sort();
      expect(keys).toEqual([`${hlsPrefix('v1', 'up1')}/index.m3u8`, `${hlsPrefix('v1', 'up1')}/segment_0000.ts`]);
      expect(prisma.lessonVideo.update).toHaveBeenLastCalledWith({
        where: { id: 'v1' },
        data: { hls_status: 'READY', hls_prefix: 'hls/v1/up1', hls_error: null, duration: 125 },
      });
      expect(ffmpeg.cleanup).toHaveBeenCalledWith(workDir);
    });

    it('skips a job for a replaced video', async () => {
      prisma.lessonVideo.findUnique.mockResolvedValue({ ...video, upload_id: 'newer' });
      await expect(service.transcode({ video_id: 'v1', upload_id: 'up1' })).resolves.toEqual({
        status: 'skipped (video replaced or removed)',
      });
      expect(ffmpeg.createWorkDir).not.toHaveBeenCalled();
    });

    it('discards files when the video was replaced during the transcode', async () => {
      prisma.lessonVideo.findUnique.mockResolvedValueOnce(video).mockResolvedValueOnce({ upload_id: 'newer' });
      ffmpeg.probe.mockResolvedValue({ has_video: true, has_audio: false, duration: 10 });
      await expect(service.transcode({ video_id: 'v1', upload_id: 'up1' })).resolves.toEqual({
        status: 'discarded (video replaced)',
      });
      expect(storage.removePrefix).toHaveBeenCalledWith('hls/v1/up1/');
    });

    it('marks FAILED and rethrows on errors', async () => {
      prisma.lessonVideo.findUnique.mockResolvedValue(video);
      ffmpeg.probe.mockResolvedValue({ has_video: false, has_audio: true, duration: 10 });
      await expect(service.transcode({ video_id: 'v1', upload_id: 'up1' })).rejects.toThrow('no video stream');
      expect(prisma.lessonVideo.updateMany).toHaveBeenCalledWith({
        where: { id: 'v1', upload_id: 'up1' },
        data: { hls_status: 'FAILED', hls_error: 'The file has no video stream' },
      });
      expect(ffmpeg.cleanup).toHaveBeenCalled();
    });
  });

  describe('playlist', () => {
    it('signs every segment', async () => {
      prisma.lessonVideo.findUnique.mockResolvedValue(makeVideo({ hls_status: 'READY', hls_prefix: 'hls/v1/up1' }));
      storage.readText.mockResolvedValue('#EXTM3U\n#EXTINF:6,\nsegment_0000.ts\n#EXT-X-ENDLIST');
      storage.getDownloadUrl.mockImplementation(async (key: string) => ({ url: `https://s/${key}?sig`, expires_at: new Date() }));
      const playlist = await service.playlist('l1');
      expect(storage.readText).toHaveBeenCalledWith('hls/v1/up1/index.m3u8');
      expect(playlist).toContain('https://s/hls/v1/up1/segment_0000.ts?sig');
    });

    it('404s until READY', async () => {
      prisma.lessonVideo.findUnique.mockResolvedValue(makeVideo({ hls_status: 'PROCESSING' }));
      await expect(service.playlist('l1')).rejects.toThrow(NotFoundException);
    });
  });

  it('removeFiles ignores videos without HLS', async () => {
    await service.removeFiles(null);
    expect(storage.removePrefix).not.toHaveBeenCalled();
    await service.removeFiles('hls/v1/up1');
    expect(storage.removePrefix).toHaveBeenCalledWith('hls/v1/up1/');
  });
});
