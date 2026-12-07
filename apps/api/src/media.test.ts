import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { mkdtemp, open, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ffmpeg from '@ffmpeg-installer/ffmpeg';
import ffprobe from 'ffprobe-static';
import { MAX_VIDEO_BYTES, MAX_VIDEO_SECONDS, normalizeVideo, probeVideo } from './media.ts';

vi.mock('node:child_process', async (original) => {
  const actual = await original<typeof import('node:child_process')>();
  return { ...actual, spawn: vi.fn(actual.spawn) };
});

let directory: string;
async function run(binary: string, args: string[]) {
  return await new Promise<string>((done, reject) => {
    const child = spawn(binary, args, { shell: false, windowsHide: true });
    let stdout = ''; let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += String(chunk); });
    child.stderr.on('data', (chunk) => { stderr += String(chunk); });
    child.on('error', reject);
    child.on('close', (code) => code === 0 ? done(stdout) : reject(new Error(`Fixture binary failed: ${stderr}`)));
  });
}
async function color(name: string, options: { size?: string; rate?: number; duration?: number; codec?: string } = {}) {
  const file = join(directory, name);
  await run(ffmpeg.path, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=blue:s=${options.size ?? '64x64'}:r=${options.rate ?? 12}`,
    '-t', String(options.duration ?? 0.4), '-an', '-c:v', options.codec ?? 'libx264', '-pix_fmt', 'yuv420p', '-metadata', 'comment=private-fixture-source-location', '-metadata:s:v:0', 'handler_name=private-fixture-stream-location', file]);
  return file;
}
beforeAll(async () => { directory = await mkdtemp(join(tmpdir(), 'sahay-media-test-')); });
afterAll(async () => { await rm(directory, { recursive: true, force: true }); });

describe('actual video normalization', () => {
  it('normalizes real footage to bounded H264 MP4 and strips source metadata', async () => {
    const source = await color('source.mp4', { size: '1440x900', rate: 25 });
    const output = join(directory, 'normalized.mp4');
    const result = await normalizeVideo(source, output);
    expect(result.mime).toBe('video/mp4');
    expect(result.durationSeconds).toBeGreaterThan(0);
    expect(result.durationSeconds).toBeLessThanOrEqual(MAX_VIDEO_SECONDS + 0.25);
    expect(result.bytes).toBe((await stat(output)).size);
    expect(result.bytes).toBeLessThanOrEqual(MAX_VIDEO_BYTES);
    const normalized = await probeVideo(output);
    expect(normalized).toMatchObject({ format: 'mp4', videoCodec: 'h264', fps: 24 });
    expect(normalized.width).toBeLessThanOrEqual(1280);
    expect(normalized.height).toBeLessThanOrEqual(720);
    expect(normalized.width % 2).toBe(0);
    expect(normalized.height % 2).toBe(0);
    const metadata = await run(ffprobe.path, ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', output]);
    expect(metadata).not.toContain('private-fixture-source-location');
    expect(metadata).not.toContain('private-fixture-stream-location');
    expect((await readFile(output)).subarray(4, 8).toString()).toBe('ftyp');
  });
  it.each([['input.webm', 'libvpx', 'webm'], ['input.ogv', 'libtheora', 'ogg']])('accepts real %s input independent of its filename', async (filename, codec, format) => {
    const source = await color(filename, { codec });
    expect(await probeVideo(source)).toMatchObject({ format });
    const output = join(directory, `${format}-normalized.mp4`);
    expect(await normalizeVideo(source, output)).toMatchObject({ mime: 'video/mp4' });
    expect(await probeVideo(output)).toMatchObject({ format: 'mp4', videoCodec: 'h264' });
  });
  it('preserves an audio track as AAC while normalizing video', async () => {
    const source = join(directory, 'with-audio.mp4');
    await run(ffmpeg.path, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=64x64:r=12',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100', '-t', '0.5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', source]);
    const output = join(directory, 'with-audio-normalized.mp4');
    await normalizeVideo(source, output);
    expect(await probeVideo(output)).toMatchObject({ videoCodec: 'h264', audioCodecs: ['aac'] });
  });
  it('accepts portrait dimensions within the rotated 4K limit', async () => {
    const source = await color('portrait.mp4', { size: '64x2200', rate: 10, duration: 0.2 });
    expect(await probeVideo(source)).toMatchObject({ width: 64, height: 2200 });
    const output = join(directory, 'portrait-normalized.mp4');
    await normalizeVideo(source, output);
    expect((await probeVideo(output)).height).toBeLessThanOrEqual(720);
  });
  it('rejects a real 31-second clip before producing playable output', async () => {
    const source = await color('overlong.mp4', { size: '16x16', rate: 1, duration: 31 });
    const output = join(directory, 'overlong-normalized.mp4');
    await expect(normalizeVideo(source, output)).rejects.toMatchObject({ code: 'VIDEO_TOO_LONG', status: 400 });
    await expect(stat(output)).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('rejects oversized files before probing or encoding', async () => {
    const source = join(directory, 'oversized.mp4');
    const handle = await open(source, 'w');
    await handle.truncate(MAX_VIDEO_BYTES + 1);
    await handle.close();
    await expect(probeVideo(source)).rejects.toMatchObject({ code: 'VIDEO_TOO_LARGE', status: 413 });
  });
  it.each(['not a video', '', '\u0000\u0000\u0000\u0018ftypisom corrupt payload'])('rejects disguised/corrupt bytes safely: %j', async (contents) => {
    const source = join(directory, 'disguised.mp4');
    await writeFile(source, contents);
    const error = await probeVideo(source).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: 'INVALID_MEDIA' });
    expect(String(error)).not.toContain(directory);
    expect(error).not.toHaveProperty('cause');
  });
  it('rejects audio-only MP4 containers', async () => {
    const source = join(directory, 'audio-only.m4a');
    await run(ffmpeg.path, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100', '-t', '0.4', '-c:a', 'aac', source]);
    await expect(probeVideo(source)).rejects.toMatchObject({ code: 'INVALID_MEDIA' });
  });
  it('rejects dimensions beyond the bounded decoder workload', async () => {
    const source = await color('too-wide.mp4', { size: '3842x16', rate: 10, duration: 0.2 });
    await expect(probeVideo(source)).rejects.toMatchObject({ code: 'INVALID_MEDIA' });
  });
  it('rejects frame rates above 60 fps', async () => {
    const source = await color('too-fast.mp4', { size: '16x16', rate: 61, duration: 0.2 });
    await expect(probeVideo(source)).rejects.toMatchObject({ code: 'INVALID_MEDIA' });
  });
  it('waits for a timed-out subprocess to close before releasing its output files', async () => {
    const source = await color('timeout-source.mp4');
    const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn(() => true) });
    vi.mocked(spawn).mockImplementationOnce(() => child as unknown as ReturnType<typeof spawn>);
    vi.useFakeTimers();
    const pending = probeVideo(source);
    let settled = false;
    void pending.catch(() => { settled = true; });
    try {
      await vi.waitFor(() => expect(vi.mocked(spawn).mock.results.at(-1)?.value).toBe(child));
      await vi.advanceTimersByTimeAsync(15_000);
      expect(child.kill).toHaveBeenCalledWith('SIGKILL');
      expect(settled).toBe(false);
      child.emit('close', null);
      await expect(pending).rejects.toMatchObject({ code: 'MEDIA_TIMEOUT' });
    } finally {
      child.emit('close', null);
      vi.useRealTimers();
    }
  });
});
