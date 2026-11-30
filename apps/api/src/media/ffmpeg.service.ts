import { Injectable, Logger } from '@nestjs/common';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { envs } from '../config/envs';
import { buildHlsArgs, type HlsOptions, parseProbe, type ProbeResult, probeArgs } from './ffmpeg.utils';

/** Last lines of stderr are enough to explain a failure. */
const MAX_STDERR = 4000;

export class FfmpegError extends Error {
  constructor(
    message: string,
    readonly stderr: string,
  ) {
    super(message);
    this.name = 'FfmpegError';
  }
}

/** Runs ffprobe / ffmpeg (FFMPEG_PATH, FFPROBE_PATH) as child processes. */
@Injectable()
export class FfmpegService {
  private readonly logger = new Logger(FfmpegService.name);

  async probe(input: string): Promise<ProbeResult> {
    const { stdout } = await this.run(envs.FFPROBE_PATH, probeArgs(input));
    try {
      return parseProbe(stdout);
    } catch {
      throw new FfmpegError('ffprobe returned unreadable output', stdout.slice(-MAX_STDERR));
    }
  }

  async transcodeHls(input: string, outDir: string, options: HlsOptions): Promise<void> {
    const startedAt = Date.now();
    await this.run(envs.FFMPEG_PATH, buildHlsArgs(input, outDir, options));
    this.logger.debug(`HLS transcode finished in ${Date.now() - startedAt}ms`);
  }

  /** A fresh scratch directory under MEDIA_TMP_DIR; always pair with `cleanup`. */
  createWorkDir(prefix: string): Promise<string> {
    return mkdtemp(join(envs.MEDIA_TMP_DIR, `${prefix}-`));
  }

  async cleanup(dir: string): Promise<void> {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }

  private run(command: string, args: string[]): Promise<{ stdout: string; stderr: string }> {
    return new Promise((resolve, reject) => {
      const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString();
      });
      child.stderr.on('data', (chunk: Buffer) => {
        stderr = (stderr + chunk.toString()).slice(-MAX_STDERR);
      });
      child.on('error', (error) => reject(new FfmpegError(`${command} could not start: ${error.message}`, stderr)));
      child.on('close', (code) => {
        if (code === 0) resolve({ stdout, stderr });
        else reject(new FfmpegError(`${command} exited with code ${code}: ${lastLine(stderr)}`, stderr));
      });
    });
  }
}

function lastLine(text: string): string {
  const lines = text.trim().split('\n');
  return lines[lines.length - 1] ?? '';
}
