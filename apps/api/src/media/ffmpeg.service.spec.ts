import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { FfmpegError, FfmpegService } from './ffmpeg.service';

const hasFfmpeg = ((): boolean => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    execFileSync('ffprobe', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe('FfmpegService', () => {
  const service = new FfmpegService();

  it('reports a missing input clearly', async () => {
    if (!hasFfmpeg) return;
    await expect(service.probe('/definitely/missing.mp4')).rejects.toThrow(FfmpegError);
  });

  // Real ffmpeg run on a generated 3s clip; skipped where ffmpeg is not installed.
  (hasFfmpeg ? it : it.skip)(
    'probes and transcodes a small video to HLS',
    async () => {
      const dir = await service.createWorkDir('ffmpeg-test');
      try {
        const input = join(dir, 'in.mp4');
        execFileSync('ffmpeg', [
          '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=3:size=320x240:rate=25',
          '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-shortest', '-c:v', 'libx264', '-c:a', 'aac', input,
        ]);
        const probe = await service.probe(input);
        expect(probe).toMatchObject({ duration: 3, width: 320, height: 240, has_video: true, has_audio: true });

        const out = join(dir, 'hls');
        execFileSync('mkdir', ['-p', out]);
        await service.transcodeHls(input, out, { maxHeight: 720, segmentSeconds: 2, hasAudio: true });
        const playlist = execFileSync('cat', [join(out, 'index.m3u8')]).toString();
        expect(playlist).toContain('#EXT-X-ENDLIST');
        expect(playlist).toContain('segment_0000.ts');
      } finally {
        await service.cleanup(dir);
      }
    },
    60_000,
  );
});
