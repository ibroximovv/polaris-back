export interface ProbeResult {
  /** Seconds, rounded; null when unknown. */
  duration: number | null;
  width: number | null;
  height: number | null;
  has_video: boolean;
  has_audio: boolean;
  format: string | null;
}

interface FfprobeJson {
  format?: { duration?: string; format_name?: string };
  streams?: { codec_type?: string; width?: number; height?: number; duration?: string }[];
}

/** Parses `ffprobe -print_format json -show_format -show_streams` output. */
export function parseProbe(output: string): ProbeResult {
  const json = JSON.parse(output) as FfprobeJson;
  const streams = json.streams ?? [];
  const video = streams.find((stream) => stream.codec_type === 'video');
  const rawDuration = Number(json.format?.duration ?? video?.duration);
  return {
    duration: Number.isFinite(rawDuration) && rawDuration > 0 ? Math.round(rawDuration) : null,
    width: video?.width ?? null,
    height: video?.height ?? null,
    has_video: video !== undefined,
    has_audio: streams.some((stream) => stream.codec_type === 'audio'),
    format: json.format?.format_name ?? null,
  };
}

export const probeArgs = (input: string): string[] => [
  '-v',
  'error',
  '-print_format',
  'json',
  '-show_format',
  '-show_streams',
  input,
];

export interface HlsOptions {
  maxHeight: number;
  segmentSeconds: number;
  hasAudio: boolean;
}

export const HLS_PLAYLIST = 'index.m3u8';

/** One H.264/AAC rendition, capped at maxHeight (never upscaled), VOD playlist with fixed segments. */
export function buildHlsArgs(input: string, outDir: string, options: HlsOptions): string[] {
  return [
    '-hide_banner',
    '-y',
    '-i',
    input,
    '-map',
    '0:v:0',
    ...(options.hasAudio ? ['-map', '0:a:0'] : []),
    '-vf',
    `scale=-2:'min(${options.maxHeight},ih)'`,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '23',
    '-profile:v',
    'main',
    '-pix_fmt',
    'yuv420p',
    // Keyframes on segment boundaries, so every segment starts cleanly.
    '-force_key_frames',
    `expr:gte(t,n_forced*${options.segmentSeconds})`,
    ...(options.hasAudio ? ['-c:a', 'aac', '-b:a', '128k', '-ac', '2'] : []),
    '-f',
    'hls',
    '-hls_time',
    String(options.segmentSeconds),
    '-hls_playlist_type',
    'vod',
    '-hls_segment_filename',
    `${outDir}/segment_%04d.ts`,
    `${outDir}/${HLS_PLAYLIST}`,
  ];
}

/**
 * Replaces every segment line of a media playlist with `sign(name)` (a signed absolute URL),
 * so a private bucket can be played without exposing it.
 */
export async function rewritePlaylist(playlist: string, sign: (segment: string) => Promise<string>): Promise<string> {
  const lines = playlist.split(/\r?\n/);
  const out: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    out.push(trimmed !== '' && !trimmed.startsWith('#') ? await sign(trimmed) : line);
  }
  return out.join('\n');
}
