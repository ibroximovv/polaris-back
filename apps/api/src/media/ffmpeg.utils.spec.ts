import { buildHlsArgs, parseProbe, rewritePlaylist } from './ffmpeg.utils';

describe('ffmpeg utils', () => {
  it('parses ffprobe output', () => {
    const output = JSON.stringify({
      format: { duration: '125.6', format_name: 'mov,mp4' },
      streams: [{ codec_type: 'video', width: 1920, height: 1080 }, { codec_type: 'audio' }],
    });
    expect(parseProbe(output)).toEqual({
      duration: 126,
      width: 1920,
      height: 1080,
      has_video: true,
      has_audio: true,
      format: 'mov,mp4',
    });
    expect(parseProbe('{"streams":[{"codec_type":"audio"}]}')).toMatchObject({ duration: null, has_video: false });
  });

  it('builds HLS args with and without audio', () => {
    const withAudio = buildHlsArgs('/in.mp4', '/out', { maxHeight: 720, segmentSeconds: 6, hasAudio: true });
    expect(withAudio).toEqual(expect.arrayContaining(['-c:a', 'aac', '-hls_time', '6', '/out/index.m3u8']));
    expect(withAudio).toContain("scale=-2:'min(720,ih)'");
    const silent = buildHlsArgs('/in.mp4', '/out', { maxHeight: 480, segmentSeconds: 4, hasAudio: false });
    expect(silent).not.toContain('0:a:0');
    expect(silent).not.toContain('aac');
  });

  it('signs every segment line of a playlist', async () => {
    const playlist = '#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXTINF:6.0,\nsegment_0000.ts\n#EXTINF:2.5,\nsegment_0001.ts\n#EXT-X-ENDLIST\n';
    const result = await rewritePlaylist(playlist, async (name) => `https://cdn/x/${name}?sig=1`);
    expect(result).toContain('https://cdn/x/segment_0000.ts?sig=1');
    expect(result).toContain('#EXTINF:2.5,');
    expect(result.split('\n')).toHaveLength(playlist.split('\n').length);
  });
});
