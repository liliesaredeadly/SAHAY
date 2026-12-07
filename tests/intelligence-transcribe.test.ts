import { describe, expect, it } from 'vitest';
import { createTranscriber } from '../domains/media/transcribe';

function wav(): Uint8Array {
  const data = Buffer.alloc(524);
  data.write('RIFF', 0); data.writeUInt32LE(516, 4); data.write('WAVEfmt ', 8); data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22); data.writeUInt32LE(24000, 24); data.writeUInt32LE(48000, 28);
  data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34); data.write('data', 36); data.writeUInt32LE(480, 40);
  return data;
}
const response = { sessionId: 'fixture-session', transcript: '3 people need rescue. Call 9876543210', audioDurationMs: 10, turns: [{ turnId: 1, startMs: 0, endMs: 10, transcript: '3 people need rescue. Call 9876543210', speaker: 'A' }] };
describe('documented Meta WAV transcription boundary', () => {
  it('uses the official endpoint, multipart request settings, WAV part and JSON response', async () => {
    let requestedUrl = ''; let request: RequestInit | undefined;
    const transport: typeof fetch = async (url, init) => { requestedUrl = String(url); request = init; return new Response(JSON.stringify(response), { status: 200 }); };
    const result = await createTranscriber({ apiKey: 'fixture-token', fetch: transport }).transcribe({ audio: wav() });
    expect(requestedUrl).toBe('https://api.meta.ai/v1/asr/transcribe');
    expect(request).toMatchObject({ method: 'POST', redirect: 'error', headers: { Authorization: 'Bearer fixture-token', Accept: 'application/json' } });
    const body = request!.body as FormData;
    expect(JSON.parse(await (body.get('request') as Blob).text())).toEqual({ mode: 'DIARIZATION', model: 'muse-voice-transcribe-1.0', audioEncoding: 'WAV' });
    expect((body.get('audio') as Blob).type).toBe('audio/wav');
    expect(result).toMatchObject({ status: 'ready', transcript: '3 people need rescue. Call [PHONE]', durationSeconds: .01, segments: [{ text: '3 people need rescue. Call [PHONE]', startSeconds: 0, endSeconds: .01, speaker: 'A' }] });
    expect(result.flags).toContain('transcript_requires_review');
    expect(result).not.toHaveProperty('confidence');
  });
  it('makes no request without a key or when WAV format is invalid', async () => {
    let calls = 0;
    const transport: typeof fetch = async () => { calls++; throw new Error('must not request'); };
    const absent = await createTranscriber({ fetch: transport }).transcribe({ audio: wav() });
    const invalid = await createTranscriber({ apiKey: 'fixture-token', fetch: transport }).transcribe({ audio: new Uint8Array([1,2,3]) });
    expect(absent).toMatchObject({ status: 'unavailable', transcript: null, flags: expect.arrayContaining(['transcription_unconfigured', 'manual_verification_required']) });
    expect(invalid).toMatchObject({ status: 'failed', transcript: null, flags: expect.arrayContaining(['unsupported_audio_format']) });
    expect(calls).toBe(0);
  });
  it('fails safely for upstream errors, malformed responses and out of bounds turns', async () => {
    for (const fake of [new Response('private key upstream body', { status: 429 }), new Response(JSON.stringify({ transcript: 'invented' }), { status: 200 }), new Response(JSON.stringify({ ...response, turns: [{ ...response.turns[0], endMs: 1000 }] }), { status: 200 })]) {
      const result = await createTranscriber({ apiKey: 'fixture-secret', fetch: async () => fake }).transcribe({ audio: wav() });
      expect(result.status).toBe('failed');
      expect(result.transcript).toBeNull();
      expect(JSON.stringify(result)).not.toMatch(/fixture-secret|private key|invented/);
      expect(result.flags).toContain('manual_verification_required');
    }
  });
  it('rejects non-official endpoint configuration without retaining the rejected URL', () => {
    expect(() => createTranscriber({ apiKey: 'fixture-secret', baseUrl: 'https://evil.example/v1' })).toThrow('official Meta endpoint');
  });
});
