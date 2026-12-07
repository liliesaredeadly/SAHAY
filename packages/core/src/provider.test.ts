import { afterEach, describe, expect, it, vi } from 'vitest';
import { createProvider, ProviderError } from './provider.ts';
import type { ProviderInput } from './types.ts';

const schema = {
  type: 'object',
  properties: { location: { type: ['string', 'null'] } },
  required: ['location'],
  additionalProperties: false,
};
const input: ProviderInput = { system: 'Extract source evidence.', message: 'Water is rising.', schema };
const result = { location: null };

function currentResponse(content = JSON.stringify(result), overrides: Record<string, unknown> = {}) {
  return {
    id: 'chatcmpl-fixture', object: 'chat.completion', created: 1796600000,
    model: 'muse-spark-1.3',
    choices: [{ index: 0, message: { role: 'assistant', content, refusal: null }, finish_reason: 'stop', logprobs: null }],
    usage: { prompt_tokens: 70, completion_tokens: 40, total_tokens: 110 },
    ...overrides,
  };
}

function fixture(response: unknown, status = 200) {
  const requests: Array<{ url: string; init: RequestInit }> = [];
  const transport: typeof fetch = async (url, init = {}) => {
    requests.push({ url: String(url), init });
    return new Response(JSON.stringify(response), { status, headers: { 'content-type': 'application/json' } });
  };
  return { requests, fetch: transport };
}

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('Meta HTTP provider', () => {
  it('leaves an unconfigured installation usable without making a request', async () => {
    const boundary = fixture(currentResponse());
    const provider = createProvider({ fetch: boundary.fetch });
    expect(provider).toMatchObject({ name: 'meta', model: 'muse-spark-1.3', configured: false, supportsVideo: true });
    await expect(provider.generate(input)).rejects.toMatchObject({ name: 'ConfigError', code: 'NOT_CONFIGURED', retryable: false });
    expect(boundary.requests).toHaveLength(0);
  });

  it('sends current structured-output requests to the allowlisted authenticated endpoint', async () => {
    const boundary = fixture(currentResponse());
    const provider = createProvider({ apiKey: 'fixture-token', fetch: boundary.fetch });
    const response = await provider.generate(input);
    expect(response).toMatchObject({ data: { location: null }, model: 'muse-spark-1.3', usage: { inputTokens: 70, outputTokens: 40 } });
    expect(response.latencyMs).toBeGreaterThanOrEqual(0);
    expect(boundary.requests).toHaveLength(1);
    const request = boundary.requests[0];
    expect(request.url).toBe('https://api.meta.ai/v1/chat/completions');
    expect(request.init).toMatchObject({ method: 'POST', redirect: 'error', headers: { Authorization: 'Bearer fixture-token', 'Content-Type': 'application/json' } });
    expect(JSON.parse(String(request.init.body))).toEqual({
      model: 'muse-spark-1.3', messages: [{ role: 'system', content: 'Extract source evidence.' }, { role: 'user', content: 'Water is rising.' }],
      reasoning_effort: 'low', max_completion_tokens: 4096, stream: false, store: false,
      response_format: { type: 'json_schema', json_schema: { name: 'disaster_triage', strict: true, schema } },
    });
  });

  it('respects explicit model and token-budget configuration', async () => {
    const boundary = fixture(currentResponse());
    const provider = createProvider({ apiKey: 'fixture-token', model: 'muse-ember-1.0', maxCompletionTokens: 2048, fetch: boundary.fetch });
    const response = await provider.generate(input);
    expect(response.model).toBe('muse-ember-1.0');
    expect(JSON.parse(String(boundary.requests[0].init.body))).toMatchObject({ model: 'muse-ember-1.0', max_completion_tokens: 2048 });
  });

  it('sends normalized MP4 evidence as native video only in current mode', async () => {
    const boundary = fixture(currentResponse());
    await createProvider({ apiKey: 'fixture-token', fetch: boundary.fetch }).generate({ ...input, video: { dataUrl: 'data:video/mp4;base64,AAAA' } });
    expect(JSON.parse(String(boundary.requests[0].init.body)).messages[1].content).toEqual([
      { type: 'text', text: 'Water is rising.' },
      { type: 'video_url', video_url: { url: 'data:video/mp4;base64,AAAA' } },
    ]);
  });

  it.each(['meta', 'llama'] as const)('sends bounded private timestamped image frames in %s mode', async (name) => {
    const payload = name === 'meta' ? currentResponse() : { completion_message: { role: 'assistant', content: '{"location":null}', stop_reason: 'stop' } };
    const boundary = fixture(payload);
    await createProvider({ provider: name, apiKey: 'fixture-token', fetch: boundary.fetch }).generate({ ...input, images: [{ dataUrl: 'data:image/jpeg;base64,AAAA', atSeconds: 2 }] });
    expect(JSON.parse(String(boundary.requests[0]!.init.body)).messages[1].content).toEqual([
      { type: 'text', text: input.message },
      { type: 'text', text: 'Frame 0 at 2 seconds; unverified visual evidence.' },
      { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } },
    ]);
  });
  it.each(['https://example.com/private.jpg', 'data:image/svg+xml;base64,AAAA', 'data:image/jpeg;base64,!bad'])('rejects unsafe frame sources before sending credentials: %s', async dataUrl => {
    const boundary = fixture(currentResponse());
    await expect(createProvider({ apiKey: 'fixture-token', fetch: boundary.fetch }).generate({ ...input, images: [{ dataUrl, atSeconds: null }] })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(boundary.requests).toHaveLength(0);
  });
  it('bounds frame count and timestamps before transport', async () => {
    const boundary = fixture(currentResponse());
    const local = createProvider({ apiKey: 'fixture-token', fetch: boundary.fetch });
    await expect(local.generate({ ...input, images: Array.from({ length: 13 }, () => ({ dataUrl: 'data:image/jpeg;base64,AAAA', atSeconds: 0 })) })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(local.generate({ ...input, images: [{ dataUrl: 'data:image/jpeg;base64,AAAA', atSeconds: -1 }] })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(boundary.requests).toHaveLength(0);
  });

  it.each(['https://example.com/clip.mp4', 'data:video/webm;base64,AAAA', 'data:video/mp4;base64,!bad'])('rejects unnormalized video input: %s', async (dataUrl) => {
    const boundary = fixture(currentResponse());
    await expect(createProvider({ apiKey: 'fixture-token', fetch: boundary.fetch }).generate({ ...input, video: { dataUrl } })).rejects.toMatchObject({ code: 'INVALID_INPUT', retryable: false });
    expect(boundary.requests).toHaveLength(0);
  });

  it.each([
    'http://api.meta.ai/v1', 'https://example.com/v1', 'https://api.meta.ai.evil.test/v1',
    'https://api.meta.ai/v1?key=secret', 'https://user:secret@api.meta.ai/v1',
    'https://api.llama.com/v1', 'https://api.meta.ai/v1/',
  ])('rejects unsafe or mismatched origins before transport: %s', (baseUrl) => {
    const boundary = fixture(currentResponse());
    expect(() => createProvider({ apiKey: 'fixture-token', baseUrl, fetch: boundary.fetch })).toThrow(ProviderError);
    expect(boundary.requests).toHaveLength(0);
  });

  it('keeps configuration-error messages free of rejected values', () => {
    try { createProvider({ apiKey: 'fixture-private-key', baseUrl: 'https://private-key.example/v1' }); }
    catch (error) {
      expect(error).toMatchObject({ name: 'ConfigError', code: 'INVALID_CONFIG', retryable: false });
      expect(String(error)).not.toMatch(/fixture-private-key|private-key\.example/);
      return;
    }
    throw new Error('Unsafe configuration was accepted');
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])('rejects invalid timeout configuration: %s', (timeoutMs) => {
    expect(() => createProvider({ timeoutMs })).toThrow(ProviderError);
  });

  it.each([0, -1, 1.5, Number.NaN])('rejects invalid token budget: %s', (maxCompletionTokens) => {
    expect(() => createProvider({ maxCompletionTokens })).toThrow(ProviderError);
  });

  it('returns a redacted retryable failure without retrying a 429', async () => {
    const boundary = fixture({ error: { message: 'fixture-private-key and private report text' } }, 429);
    const provider = createProvider({ apiKey: 'fixture-private-key', fetch: boundary.fetch });
    const error = await provider.generate(input).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: 'UPSTREAM_ERROR', status: 429, retryable: true });
    expect(String(error)).not.toMatch(/fixture-private-key|private report/);
    expect(boundary.requests).toHaveLength(1);
  });

  it.each([[401, false], [403, false], [400, false], [408, true], [500, true], [503, true]])('classifies HTTP %s for worker retries', async (status, retryable) => {
    const boundary = fixture({ error: { message: 'sensitive upstream body' } }, status as number);
    await expect(createProvider({ apiKey: 'fixture-token', fetch: boundary.fetch }).generate(input)).rejects.toMatchObject({ code: 'UPSTREAM_ERROR', status, retryable });
  });

  it('sanitizes connection failures without retaining a sensitive cause', async () => {
    const transport: typeof fetch = async () => { throw new Error('fixture-private-key in request URL'); };
    const error = await createProvider({ apiKey: 'fixture-private-key', fetch: transport }).generate(input).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: 'NETWORK_ERROR', retryable: true });
    expect(String(error)).not.toContain('fixture-private-key');
    expect(error).not.toHaveProperty('cause');
  });

  it('rejects malformed JSON content instead of manufacturing extraction data', async () => {
    const boundary = fixture(currentResponse('{"location":private report'));
    const error = await createProvider({ apiKey: 'fixture-token', fetch: boundary.fetch }).generate(input).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: 'INVALID_RESPONSE', retryable: false });
    expect(String(error)).not.toContain('private report');
  });

  it.each([
    { choices: [] },
    { choices: [{ message: { role: 'assistant', content: null }, finish_reason: 'stop' }] },
    { choices: [{ message: { role: 'assistant', content: { type: 'text', text: '{}' } }, finish_reason: 'stop' }] },
  ])('rejects invalid current-provider envelopes: %j', async (response) => {
    const boundary = fixture(response);
    await expect(createProvider({ apiKey: 'fixture-token', fetch: boundary.fetch }).generate(input)).rejects.toMatchObject({ code: 'INVALID_RESPONSE', retryable: false });
  });

  it('rejects a provider refusal even when content looks like valid JSON', async () => {
    const boundary = fixture(currentResponse('{}', { choices: [{ index: 0, message: { role: 'assistant', content: '{}', refusal: 'private reason' }, finish_reason: 'stop' }] }));
    await expect(createProvider({ apiKey: 'fixture-token', fetch: boundary.fetch }).generate(input)).rejects.toMatchObject({ code: 'REFUSED', retryable: false });
  });

  it.each(['length', 'content_filter', 'tool_calls'])('rejects unfinished or filtered output: %s', async (finishReason) => {
    const boundary = fixture(currentResponse('{}', { choices: [{ index: 0, message: { role: 'assistant', content: '{}', refusal: null }, finish_reason: finishReason }] }));
    await expect(createProvider({ apiKey: 'fixture-token', fetch: boundary.fetch }).generate(input)).rejects.toMatchObject({ retryable: false });
  });

  it('rejects a malformed upstream HTTP JSON envelope safely', async () => {
    const transport: typeof fetch = async () => new Response('private upstream html', { status: 200 });
    const error = await createProvider({ apiKey: 'fixture-token', fetch: transport }).generate(input).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: 'INVALID_RESPONSE', retryable: false });
    expect(String(error)).not.toContain('private upstream html');
  });

  it('aborts timed-out work and releases its timer', async () => {
    vi.useFakeTimers();
    let sentSignal: AbortSignal | null | undefined;
    const transport: typeof fetch = async (_url, init) => { sentSignal = init?.signal; return await new Promise<Response>(() => {}); };
    const pending = createProvider({ apiKey: 'fixture-token', timeoutMs: 25, fetch: transport }).generate(input);
    const rejected = expect(pending).rejects.toMatchObject({ code: 'TIMEOUT', retryable: true });
    await vi.advanceTimersByTimeAsync(25);
    await rejected;
    expect(sentSignal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels caller-aborted work without exposing the abort reason', async () => {
    const controller = new AbortController();
    const remove = vi.spyOn(controller.signal, 'removeEventListener');
    let sentSignal: AbortSignal | null | undefined;
    const transport: typeof fetch = async (_url, init) => { sentSignal = init?.signal; return await new Promise<Response>(() => {}); };
    const pending = createProvider({ apiKey: 'fixture-token', fetch: transport }).generate({ ...input, signal: controller.signal });
    controller.abort('private reason');
    const error = await pending.catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: 'ABORTED', retryable: false });
    expect(sentSignal?.aborted).toBe(true);
    expect(String(error)).not.toContain('private reason');
    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
  });

  it('does not send already cancelled input', async () => {
    const boundary = fixture(currentResponse());
    const controller = new AbortController();
    controller.abort();
    await expect(createProvider({ apiKey: 'fixture-token', fetch: boundary.fetch }).generate({ ...input, signal: controller.signal })).rejects.toMatchObject({ code: 'ABORTED', retryable: false });
    expect(boundary.requests).toHaveLength(0);
  });

  it('releases abort listeners and deadlines after a successful response', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const remove = vi.spyOn(controller.signal, 'removeEventListener');
    const boundary = fixture(currentResponse());
    await createProvider({ apiKey: 'fixture-token', fetch: boundary.fetch }).generate({ ...input, signal: controller.signal });
    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('explicit legacy Llama provider', () => {
  it.each(['{"location":null}', { type: 'text', text: '{"location":null}' }])('normalizes the official completion_message envelope: %j', async (content) => {
    const boundary = fixture({ id: 'legacy-fixture', completion_message: { role: 'assistant', content, stop_reason: 'stop', tool_calls: null }, metrics: [{ metric: 'num_prompt_tokens', value: 25, unit: 'tokens' }] });
    const provider = createProvider({ provider: 'llama', apiKey: 'fixture-token', fetch: boundary.fetch });
    expect(provider).toMatchObject({ name: 'llama', configured: true, supportsVideo: false });
    expect(await provider.generate(input)).toMatchObject({ data: { location: null }, model: 'Llama-4-Maverick-17B-128E-Instruct-FP8' });
    expect(boundary.requests[0].url).toBe('https://api.llama.com/v1/chat/completions');
    expect(JSON.parse(String(boundary.requests[0].init.body))).toEqual({
      model: 'Llama-4-Maverick-17B-128E-Instruct-FP8', messages: [{ role: 'system', content: 'Extract source evidence.' }, { role: 'user', content: 'Water is rising.' }],
      max_completion_tokens: 4096, stream: false,
      response_format: { type: 'json_schema', json_schema: { name: 'disaster_triage', schema } },
    });
  });

  it('rejects legacy video before sending any credential or content', async () => {
    const boundary = fixture(currentResponse());
    const provider = createProvider({ provider: 'llama', apiKey: 'fixture-token', fetch: boundary.fetch });
    await expect(provider.generate({ ...input, video: { dataUrl: 'data:video/mp4;base64,AAAA' } })).rejects.toMatchObject({ code: 'UNSUPPORTED_MEDIA', retryable: false });
    expect(boundary.requests).toHaveLength(0);
  });

  it('rejects truncated legacy responses', async () => {
    const boundary = fixture({ completion_message: { role: 'assistant', content: '{}', stop_reason: 'length' } });
    await expect(createProvider({ provider: 'llama', apiKey: 'fixture-token', fetch: boundary.fetch }).generate(input)).rejects.toMatchObject({ code: 'TRUNCATED', retryable: false });
  });

  it('does not accept a current-provider envelope in legacy mode', async () => {
    const boundary = fixture(currentResponse());
    await expect(createProvider({ provider: 'llama', apiKey: 'fixture-token', fetch: boundary.fetch }).generate(input)).rejects.toMatchObject({ code: 'INVALID_RESPONSE', retryable: false });
  });
});
