import { spawn } from 'node:child_process';
import { open, rm, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import ffmpeg from '@ffmpeg-installer/ffmpeg';
import ffprobe from 'ffprobe-static';
import { AppError } from './errors.ts';
import { measurePacketTiming, packetTimingArgs } from '../../../domains/media/packet-timing.ts';
import {VIDEO_SECONDS,VIDEO_DURATION_LIMIT} from '../../../domains/media/limits.ts';

export const MAX_VIDEO_BYTES = 25 * 1024 * 1024;
export const MAX_VIDEO_SECONDS = VIDEO_SECONDS;
export interface VideoProbe {
  durationSeconds: number; bytes: number; width: number; height: number; fps: number;
  format: 'mp4' | 'webm' | 'ogg'; videoCodec: string; audioCodecs: string[];
}
function invalidMedia(): AppError { return new AppError('INVALID_MEDIA', 'Upload a supported, valid video with bounded dimensions and frame rate.', 400); }

async function run(binary: string, args: string[], timeoutMs: number, probing: boolean): Promise<string> {
  return await new Promise<string>((done, reject) => {
    const child = spawn(binary, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = ''; let settled = false; let processError: AppError | undefined;
    const finish = (error?: AppError) => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      if (error) reject(error); else done(stdout);
    };
    const timer = setTimeout(() => {
      processError = new AppError('MEDIA_TIMEOUT', 'Video processing exceeded its time limit.', 422);
      child.kill('SIGKILL');
    }, timeoutMs);
    child.stdout.on('data', (chunk) => {
      if (processError) return;
      if (stdout.length + chunk.length > 1_048_576) {
        processError = invalidMedia(); child.kill('SIGKILL');
      } else stdout += String(chunk);
    });
    child.stderr.on('data', () => { /* Drain diagnostics; never expose media bytes or local paths. */ });
    child.on('error', () => finish(new AppError('MEDIA_PROCESSING_FAILED', 'Video processing is temporarily unavailable.', 422)));
    child.on('close', (code) => finish(processError ?? (code === 0 ? undefined : probing ? invalidMedia() : new AppError('MEDIA_PROCESSING_FAILED', 'The video could not be normalized.', 422))));
  });
}
function rate(value: unknown): number {
  if (typeof value !== 'string') return 0;
  const parts = value.split('/');
  const result = parts.length === 2 ? Number(parts[0]) / Number(parts[1]) : Number(value);
  return Number.isFinite(result) && result > 0 ? result : 0;
}
function numeric(value: unknown): number {
  const result = typeof value === 'number' || typeof value === 'string' ? Number(value) : Number.NaN;
  return Number.isFinite(result) ? result : 0;
}

export async function probeVideo(path: string): Promise<VideoProbe> {
  try {
    const file = await stat(path);
    if (file.size > MAX_VIDEO_BYTES) throw new AppError('VIDEO_TOO_LARGE', 'Video uploads must be at most 25 MiB.', 413);
    if (!file.isFile() || file.size < 12) throw invalidMedia();
    const handle = await open(path, 'r');
    const header = Buffer.alloc(16);
    try { await handle.read(header, 0, header.length, 0); } finally { await handle.close(); }
    const format: VideoProbe['format'] | undefined = header.subarray(4, 8).toString() === 'ftyp' ? 'mp4'
      : header.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) ? 'webm'
      : header.subarray(0, 4).toString() === 'OggS' ? 'ogg' : undefined;
    if (!format) throw invalidMedia();
    const output = await run(ffprobe.path, ['-v', 'error', '-protocol_whitelist', 'file,pipe', '-show_streams', '-show_format', '-of', 'json', path], 15_000, true);
    let probed: { streams?: Array<Record<string, any>>; format?: Record<string, any> };
    try { probed = JSON.parse(output); } catch { throw invalidMedia(); }
    const streams = Array.isArray(probed.streams) ? probed.streams : [];
    const video = streams.find((stream) => stream.codec_type === 'video' && !stream.disposition?.attached_pic);
    const actualFormat = String(probed.format?.format_name ?? '');
    if (!video || (format === 'mp4' && !actualFormat.includes('mp4')) || (format === 'webm' && !actualFormat.includes('webm')) || (format === 'ogg' && !actualFormat.includes('ogg'))) throw invalidMedia();
    const width = numeric(video.width); const height = numeric(video.height);
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 2 || height < 2
      || !((width <= 3840 && height <= 2160) || (width <= 2160 && height <= 3840))) throw invalidMedia();
    const nominalRate = rate(video.r_frame_rate);
    let fps = rate(video.avg_frame_rate) || nominalRate;
    const usableHeaderRate = fps > 0 && fps <= 60 && nominalRate <= 60;
    let durationSeconds = Math.max(numeric(probed.format?.duration), ...streams.map((stream) => numeric(stream.duration)));
    if (format === 'webm' && (durationSeconds <= 0 || !usableHeaderRate)) {
      const timing = await run(ffprobe.path, ['-v', 'error', '-protocol_whitelist', 'file,pipe', ...packetTimingArgs, path], 15_000, true);
      const measured = measurePacketTiming(timing, usableHeaderRate ? undefined : video.index);
      if (durationSeconds <= 0) durationSeconds = measured.duration;
      // Variable-rate browser captures can report a timestamp frequency as the nominal frame rate.
      if (!usableHeaderRate) fps = measured.frameRate;
    } else if (!usableHeaderRate) {
      throw invalidMedia();
    }
    if (!(fps > 0 && fps <= 60)) throw invalidMedia();
    if (durationSeconds <= 0) throw invalidMedia();
    if (durationSeconds > VIDEO_DURATION_LIMIT) throw new AppError('VIDEO_TOO_LONG', 'Video uploads must be at most 30 seconds, allowing 0.25 seconds for container timing.', 400);
    return { durationSeconds, bytes: file.size, width, height, fps, format, videoCodec: String(video.codec_name ?? ''),
      audioCodecs: streams.filter((stream) => stream.codec_type === 'audio').map((stream) => String(stream.codec_name ?? '')) };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw invalidMedia();
  }
}

export async function normalizeVideo(inputPath: string, outputPath: string): Promise<{ durationSeconds: number; bytes: number; mime: 'video/mp4' }> {
  if (resolve(inputPath) === resolve(outputPath)) throw invalidMedia();
  const source = await probeVideo(inputPath);
  try {
    await run(ffmpeg.path, [
      '-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-threads', '2', '-filter_threads', '1',
      '-protocol_whitelist', 'file,pipe', '-i', inputPath,
      '-map', '0:v:0', '-map', '0:a:0?', '-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1',
      '-vf', "scale='min(1280,iw)':'min(720,ih)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2,fps=24",
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-pix_fmt', 'yuv420p', '-threads', '2',
      '-c:a', 'aac', '-b:a', '96k', '-ac', '2', '-ar', '44100', '-metadata:s:v:0', 'rotate=0',
      '-movflags', '+faststart', '-fs', String(MAX_VIDEO_BYTES + 1), '-f', 'mp4', outputPath,
    ], 90_000, false);
    const output = await probeVideo(outputPath);
    if (output.format !== 'mp4' || output.videoCodec !== 'h264' || output.audioCodecs.some((codec) => codec !== 'aac')
      || output.width > 1280 || output.height > 720 || output.width % 2 || output.height % 2
      || Math.abs(output.fps - 24) > 0.01 || output.durationSeconds < source.durationSeconds - 0.3) throw invalidMedia();
    return { durationSeconds: output.durationSeconds, bytes: output.bytes, mime: 'video/mp4' };
  } catch (error) {
    await rm(outputPath, { force: true }).catch(() => undefined);
    if (error instanceof AppError) throw error;
    throw new AppError('MEDIA_PROCESSING_FAILED', 'The video could not be normalized.', 422);
  }
}
