import { z } from 'zod';
import { maskPii } from '../../packages/core/src/pipeline';
import {boundedJson} from '../../packages/core/src/response';

export interface TranscriberConfig { provider?: 'meta' | 'llama'; apiKey?: string; model?: string; timeoutMs?: number; baseUrl?: string; fetch?: typeof fetch }
export interface TranscriptionInput { audio: Uint8Array; filename?: string; signal?: AbortSignal }
export interface TranscriptionResult { status: 'ready' | 'unavailable' | 'failed'; transcript: string | null; segments: Array<{ text: string; startSeconds: number; endSeconds: number; speaker: string | null }>; durationSeconds: number | null; flags: string[] }
const responseSchema = z.object({ sessionId: z.string(), transcript: z.string().max(100_000), audioDurationMs: z.number().int().min(0).max(600_000), turns: z.array(z.object({ turnId: z.number().int(), startMs: z.number().int().min(0), endMs: z.number().int().min(0), transcript: z.string().max(100_000), speaker: z.string().max(100).optional() })).max(1000) });
const failed = (flag: string, unavailable = false): TranscriptionResult => ({ status: unavailable ? 'unavailable' : 'failed', transcript: null, segments: [], durationSeconds: null, flags: [flag, 'manual_verification_required'] });

/** Documented Meta file ASR: mono PCM16 WAV at 16/24 kHz, not arbitrary audio. */
function wavDuration(audio: Uint8Array): number | null {
  if (audio.byteLength < 44 || audio.byteLength > 32 * 1024 * 1024) return null;
  const view = new DataView(audio.buffer, audio.byteOffset, audio.byteLength);
  const word = (at: number) => String.fromCharCode(...audio.slice(at, at + 4));
  if (word(0) !== 'RIFF' || word(8) !== 'WAVE' || view.getUint32(4, true) + 8 !== audio.byteLength) return null;
  let sampleRate = 0; let bytes = 0;
  for (let at = 12; at + 8 <= audio.byteLength;) {
    const size = view.getUint32(at + 4, true);
    const start = at + 8;
    if (start + size > audio.byteLength) return null;
    if (word(at) === 'fmt ') {
      if (size < 16 || view.getUint16(start, true) !== 1 || view.getUint16(start + 2, true) !== 1 || view.getUint16(start + 14, true) !== 16 || view.getUint16(start + 12, true) !== 2) return null;
      sampleRate = view.getUint32(start + 4, true);
      if (![16000,24000].includes(sampleRate) || view.getUint32(start + 8, true) !== sampleRate * 2) return null;
    }
    if (word(at) === 'data') bytes += size;
    at = start + size + size % 2;
  }
  const seconds = sampleRate ? bytes / (sampleRate * 2) : 0;
  return seconds > 0 && seconds <= 600 ? seconds : null;
}

export function createTranscriber(config: TranscriberConfig = {}): { transcribe(input: TranscriptionInput): Promise<TranscriptionResult> } {
  const legacy = config.provider === 'llama';
  const official = legacy ? 'https://api.llama.com/v1' : 'https://api.meta.ai/v1';
  if (config.baseUrl && config.baseUrl !== official) throw new Error('Transcription requires the selected official Meta endpoint.');
  if (config.provider !== undefined && config.provider !== 'meta' && config.provider !== 'llama') throw new Error('Select a supported server-side transcription provider.');
  if (config.model && config.model !== 'muse-voice-transcribe-1.0') throw new Error('Select the documented Meta transcription model.');
  const key = config.apiKey?.trim();
  if (key && /[\r\n\0]/.test(key)) throw new Error('The server-side transcription credential is invalid.');
  const timeoutMs = config.timeoutMs ?? 60_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 300_000) throw new Error('The transcription deadline is invalid.');
  const transport = config.fetch ?? globalThis.fetch;
  return { async transcribe(input): Promise<TranscriptionResult> {
    if (legacy) return failed('transcription_unsupported_provider', true);
    if (!key) return failed('transcription_unconfigured', true);
    const duration = wavDuration(input.audio);
    if (duration === null) return failed('unsupported_audio_format');
    if (input.signal?.aborted) return failed('transcription_aborted');
    const controller = new AbortController();
    let timedOut = false;
    const relay = () => controller.abort();
    input.signal?.addEventListener('abort', relay, { once: true });
    const deadline = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
    let rejectAborted = () => {};
    const aborted = new Promise<never>((_resolve, reject) => { rejectAborted = () => reject(new Error('Transcription cancelled.')); controller.signal.addEventListener('abort', rejectAborted, { once: true }); });
    if (input.signal?.aborted) controller.abort();
    try {
      const body = new FormData();
      body.append('request', new Blob([JSON.stringify({ mode: 'DIARIZATION', model: 'muse-voice-transcribe-1.0', audioEncoding: 'WAV' })], { type: 'application/json' }));
      body.append('audio', new Blob([Uint8Array.from(input.audio)], { type: 'audio/wav' }), 'audio.wav');
      const request = async (): Promise<TranscriptionResult> => {
        const response = await transport('https://api.meta.ai/v1/asr/transcribe', { method: 'POST', redirect: 'error', headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' }, body, signal: controller.signal });
        if (!response.ok) { void response.body?.cancel().catch(() => undefined); return failed('transcription_upstream_error'); }
        const parsed = responseSchema.safeParse(await boundedJson(response,2_097_152,controller.signal));
        if (!parsed.success) return failed('invalid_transcription_response');
        const result = parsed.data;
        if (Math.abs(result.audioDurationMs / 1000 - duration) > .5 || result.turns.some(turn => turn.endMs < turn.startMs || turn.endMs > result.audioDurationMs)) return failed('invalid_transcription_response');
        return { status: 'ready', transcript: maskPii(result.transcript), durationSeconds: result.audioDurationMs / 1000, segments: result.turns.map(turn => ({ text: maskPii(turn.transcript), startSeconds: turn.startMs / 1000, endSeconds: turn.endMs / 1000, speaker: turn.speaker ?? null })), flags: ['transcript_requires_review', 'manual_verification_required'] };
      };
      return await Promise.race([request(), aborted]);
    } catch { return failed(timedOut ? 'transcription_timeout' : controller.signal.aborted ? 'transcription_aborted' : 'transcription_failed'); }
    finally { clearTimeout(deadline); input.signal?.removeEventListener('abort', relay); controller.signal.removeEventListener('abort', rejectAborted); }
  } };
}
