import {describe,it,expect,beforeAll,afterAll,vi} from 'vitest';
import {mkdtemp,writeFile,readFile,rm,open} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import ffmpeg from '@ffmpeg-installer/ffmpeg';
import {processAttachment} from '../domains/media/processing';
import {fileURLToPath} from 'node:url';

const liveWebmInputs = {
  video: ['-i', 'color=c=blue:s=64x64:r=25', '-c:v', 'libvpx'],
  audio: ['-i', 'sine=frequency=400:sample_rate=48000', '-c:a', 'libopus'],
};

async function makeLiveWebm(path: string, kind: keyof typeof liveWebmInputs, seconds: number) {
  await promisify(execFile)(ffmpeg.path, [
    '-v', 'error', '-y', '-f', 'lavfi', ...liveWebmInputs[kind],
    '-t', String(seconds), '-live', '1', '-f', 'webm', path,
  ], {windowsHide: true});
}
vi.mock('node:fs/promises',async(original)=>{const actual=await original<typeof import('node:fs/promises')>();return {...actual,readFile:vi.fn(actual.readFile)};});
let directory:string;beforeAll(async()=>{directory=await mkdtemp(join(tmpdir(),'sahay-new-media-'));});afterAll(async()=>{await rm(directory,{recursive:true,force:true});});
describe('private multimedia processing',()=>{
 it.each([['video','video/mp4'], ['audio','audio/wav']] as const)('accepts a live-format WebM %s without a duration header', async (kind, mime) => {
  const input=join(directory,'live-'+kind+'.webm');
  await makeLiveWebm(input,kind,1);
  const result=await processAttachment(input,kind,directory);
  expect(result.mime).toBe(mime);
  expect(result.durationSeconds).toBeCloseTo(1,1);
 });
 it('normalizes a variable-rate Chrome recording with no reliable header frame rate', async () => {
  // This clip contains only a synthetic moving shape captured with MediaRecorder.
  const input=fileURLToPath(new URL('./fixtures/chrome-canvas-recording.webm',import.meta.url));
  const result=await processAttachment(input,'video',directory);
  expect(result.mime).toBe('video/mp4');
  expect(result.durationSeconds).toBeGreaterThan(1);
  expect(result.durationSeconds).toBeLessThan(2);
 });
 it('still rejects a live WebM that actually exceeds 60 frames per second', async () => {
  const input=join(directory,'high-frame-rate.webm');
  await promisify(execFile)(ffmpeg.path,[
   '-v','error','-y','-f','lavfi','-i','color=c=blue:s=64x64:r=120',
   '-c:v','libvpx','-t','1','-live','1','-f','webm',input,
  ],{windowsHide:true});
  await expect(processAttachment(input,'video',directory)).rejects.toThrow(/bounded dimensions and frame rate/);
 });
 it.each([['video',31,'at most 30 seconds'], ['audio',61,'at most 60 seconds']] as const)('enforces the %s limit without a duration header',async(kind,seconds,message)=>{
  const input=join(directory,'overlong-'+kind+'.webm');
  await makeLiveWebm(input,kind,seconds);
  await expect(processAttachment(input,kind,directory)).rejects.toThrow(message);
 });
 it('rejects a disguised image and active SVG',async()=>{const path=join(directory,'bad.png');await writeFile(path,'<svg onload="alert(1)"></svg>');await expect(processAttachment(path,'image',directory)).rejects.toThrow();});
 it('samples timestamped frames and extracts separate PCM audio without invented observations',async()=>{const input=join(directory,'synthetic.mp4');await promisify(execFile)(ffmpeg.path,['-y','-f','lavfi','-i','color=c=blue:s=64x64:r=24','-f','lavfi','-i','sine=frequency=400:sample_rate=16000','-t','1','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac',input],{windowsHide:true});const result=await processAttachment(input,'video',directory);expect(result.mime).toBe('video/mp4');expect(result.frames.length).toBeGreaterThan(0);expect(result.frames.length).toBeLessThanOrEqual(4);expect(result.frames.every(f=>f.atSeconds!==null&&f.atSeconds>=0&&f.atSeconds<=1.3)).toBe(true);expect(result.audioPath).toBeTruthy();expect((await readFile(result.audioPath!)).subarray(0,4).toString()).toBe('RIFF');expect(result).not.toHaveProperty('people');});
 it('validates a WAV and normalizes audio to bounded transcription input',async()=>{const input=join(directory,'synthetic.wav');await promisify(execFile)(ffmpeg.path,['-y','-f','lavfi','-i','sine=frequency=400:sample_rate=16000','-t','0.5',input],{windowsHide:true});const result=await processAttachment(input,'audio',directory);expect(result.mime).toBe('audio/wav');expect(result.durationSeconds).toBeGreaterThan(0);expect(result.frames).toEqual([]);});
 it('rejects oversized files before allocating their entire contents',async()=>{const input=join(directory,'oversized.mp4');const handle=await open(input,'w');await handle.truncate(26*1024*1024);await handle.close();vi.mocked(readFile).mockClear();await expect(processAttachment(input,'video',directory)).rejects.toThrow();expect(vi.mocked(readFile).mock.calls.some(args=>args[0]===input)).toBe(false);});
 it('reports timestamps of actual normalized frames instead of arbitrary seek requests',async()=>{const input=join(directory,'fractional.mp4');await promisify(execFile)(ffmpeg.path,['-y','-f','lavfi','-i','color=c=blue:s=64x64:r=24','-t','1.1','-c:v','libx264','-pix_fmt','yuv420p',input],{windowsHide:true});const result=await processAttachment(input,'video',directory);expect(result.frames.length).toBeGreaterThan(0);for(const frame of result.frames)expect(Math.abs(frame.atSeconds!*24-Math.round(frame.atSeconds!*24))).toBeLessThan(.000001);});
 it('honors a shared frame budget and can skip unused audio extraction',async()=>{const input=join(directory,'bounded.mp4');await promisify(execFile)(ffmpeg.path,['-y','-f','lavfi','-i','color=c=blue:s=64x64:r=24','-f','lavfi','-i','sine=frequency=400:sample_rate=16000','-t','0.5','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac',input],{windowsHide:true});const result=await processAttachment(input,'video',directory,{maxFrames:1,extractAudio:false});expect(result.frames).toHaveLength(1);expect(result.audioPath).toBeNull();expect(result.hasAudio).toBe(true);});
 it('does not treat an unknown attachment kind as a valid audio request',async()=>{const input=join(directory,'unknown.wav');await promisify(execFile)(ffmpeg.path,['-y','-f','lavfi','-i','sine=frequency=400:sample_rate=16000','-t','0.2',input],{windowsHide:true});await expect(processAttachment(input,'unsupported' as never,directory)).rejects.toThrow();});
});
