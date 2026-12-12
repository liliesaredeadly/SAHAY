import type { AIProvider, ProviderInput, ProviderResponse, ProviderUsage } from './types.ts';
import {boundedJson,ResponseTooLarge} from './response.ts';

export interface ProviderConfig {
  provider?: 'meta' | 'llama' | 'gemini';
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  baseUrl?: string;
  maxCompletionTokens?: number;
  fetch?: typeof fetch;
}

export class ProviderError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  readonly status?: number;

  constructor(code: string, message: string, retryable: boolean, status?: number) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
    this.retryable = retryable;
    this.status = status;
  }
}

export class ConfigError extends ProviderError {
  constructor(code: 'NOT_CONFIGURED' | 'INVALID_CONFIG', message: string) {
    super(code, message, false);
    this.name = 'ConfigError';
  }
}

const BASE_URLS = { meta: 'https://api.meta.ai/v1', llama: 'https://api.llama.com/v1', gemini: 'https://generativelanguage.googleapis.com/v1beta' } as const;
const DEFAULT_MODELS = { meta: 'muse-spark-1.3', llama: 'Llama-4-Maverick-17B-128E-Instruct-FP8', gemini: 'gemini-3.6-flash' } as const;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalidResponse(): ProviderError {
  return new ProviderError('INVALID_RESPONSE', 'The AI provider returned an invalid structured response.', false);
}

function decodeResponse(payload: unknown, legacy: boolean): { data: unknown; usage?: ProviderUsage } {
  if (!isObject(payload)) throw invalidResponse();
  let message: Record<string, unknown>;
  let stopReason: unknown;
  if (legacy) {
    if (!isObject(payload.completion_message)) throw invalidResponse();
    message = payload.completion_message;
    stopReason = message.stop_reason;
  } else {
    if (!Array.isArray(payload.choices) || payload.choices.length !== 1 || !isObject(payload.choices[0])) throw invalidResponse();
    const choice = payload.choices[0];
    if (!isObject(choice.message)) throw invalidResponse();
    message = choice.message;
    stopReason = choice.finish_reason;
  }
  if (message.role !== 'assistant') throw invalidResponse();
  if ((typeof message.refusal === 'string' && message.refusal.trim()) || stopReason === 'content_filter') {
    throw new ProviderError('REFUSED', 'The AI provider declined this analysis. Manual review is available.', false);
  }
  if (message.refusal != null && typeof message.refusal !== 'string') throw invalidResponse();
  if (stopReason === 'length') {
    throw new ProviderError('TRUNCATED', 'The AI analysis exceeded its output budget. Manual review is available.', false);
  }
  if (stopReason !== 'stop' || (Array.isArray(message.tool_calls) && message.tool_calls.length > 0)) throw invalidResponse();
  const content = legacy && isObject(message.content) && message.content.type === 'text'
    ? message.content.text : message.content;
  if (typeof content !== 'string' || !content.trim()) throw invalidResponse();
  let data: unknown;
  try { data = JSON.parse(content); }
  catch { throw invalidResponse(); }
  let usage: ProviderUsage | undefined;
  if (!legacy && isObject(payload.usage)) {
    const { prompt_tokens: inputTokens, completion_tokens: outputTokens } = payload.usage;
    if (typeof inputTokens === 'number' && Number.isSafeInteger(inputTokens) && inputTokens >= 0
      && typeof outputTokens === 'number' && Number.isSafeInteger(outputTokens) && outputTokens >= 0) {
      usage = { inputTokens, outputTokens };
    }
  }
  return { data, ...(usage ? { usage } : {}) };
}

function decodeGemini(payload: unknown): Pick<ProviderResponse, 'data' | 'usage' | 'model'> {
  if (!isObject(payload)) throw invalidResponse();
  const refused = () => new ProviderError('REFUSED', 'The AI provider declined this analysis. Manual review is available.', false);
  if (isObject(payload.promptFeedback) && payload.promptFeedback.blockReason) throw refused();
  if (!Array.isArray(payload.candidates) || payload.candidates.length !== 1) throw invalidResponse();
  const candidate = payload.candidates[0];
  if (!isObject(candidate)) throw invalidResponse();
  if (candidate.finishReason === 'MAX_TOKENS') throw new ProviderError('TRUNCATED', 'The AI analysis exceeded its output budget.', false);
  if (['SAFETY', 'BLOCKLIST', 'RECITATION', 'PROHIBITED_CONTENT'].includes(String(candidate.finishReason))) throw refused();
  if (candidate.finishReason !== 'STOP' || !isObject(candidate.content) || candidate.content.role !== 'model' || !Array.isArray(candidate.content.parts)) throw invalidResponse();
  const parts = candidate.content.parts.filter(part => !isObject(part) || part.thought !== true);
  if (!parts.length || parts.some(part => !isObject(part) || typeof part.text !== 'string' || part.functionCall !== undefined)) throw invalidResponse();
  let data: unknown;
  try { data = JSON.parse(parts.map(part => part.text).join('')); } catch { throw invalidResponse(); }
  const meta = payload.usageMetadata;
  const usage = isObject(meta) && typeof meta.promptTokenCount === 'number' && Number.isSafeInteger(meta.promptTokenCount) && meta.promptTokenCount >= 0 &&
    typeof meta.candidatesTokenCount === 'number' && Number.isSafeInteger(meta.candidatesTokenCount) && meta.candidatesTokenCount >= 0
    ? { inputTokens: meta.promptTokenCount, outputTokens: meta.candidatesTokenCount } : undefined;
  return { data, usage, model: typeof payload.modelVersion === 'string' && /^[\w.-]{1,128}$/.test(payload.modelVersion) ? payload.modelVersion : '' };
}

// generateContent accepts a subset of JSON Schema. The consumer still checks
// the entire original Zod schema, including lengths and language patterns.
function geminiSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const result = { ...schema };
  for (const key of ['$schema', 'minLength', 'maxLength', 'pattern']) delete result[key];
  if (isObject(result.properties)) result.properties = Object.fromEntries(Object.entries(result.properties).map(([key, value]) => [key, isObject(value) ? geminiSchema(value) : value]));
  if (isObject(result.items)) result.items = geminiSchema(result.items);
  if (Array.isArray(result.anyOf)) result.anyOf = result.anyOf.map(value => isObject(value) ? geminiSchema(value) : value);
  return result;
}

function prepareBody(input: ProviderInput, provider: keyof typeof BASE_URLS, model: string, maxCompletionTokens: number): string {
  const legacy = provider === 'llama';
  if (typeof input.system !== 'string' || typeof input.message !== 'string' || !isObject(input.schema)) {
    throw new ProviderError('INVALID_INPUT', 'The AI analysis input is invalid.', false);
  }
  let content: string | Array<Record<string, unknown>> = input.message;
  if (input.images !== undefined) {
    if (!Array.isArray(input.images) || input.images.length > 12 || input.video) {
      throw new ProviderError('INVALID_INPUT', 'Provide at most twelve normalized image frames without a simultaneous video.', false);
    }
    let totalBytes = 0;
    const textPart = (text: string) => provider === 'gemini' ? { text } : { type: 'text', text };
    const parts: Array<Record<string, unknown>> = [textPart(input.message)];
    input.images.forEach((frame, index) => {
      const matched = typeof frame?.dataUrl === 'string' ? /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(frame.dataUrl) : null;
      const encoded = matched?.[2];
      const bytes = encoded ? Math.floor(encoded.length * 3 / 4) : 0;
      totalBytes += bytes;
      if (!encoded || encoded.length % 4 !== 0 || bytes > 4 * 1024 * 1024 || totalBytes > 20 * 1024 * 1024 || frame.atSeconds !== null && (!Number.isFinite(frame.atSeconds) || frame.atSeconds < 0 || frame.atSeconds > 600)) {
        throw new ProviderError('INVALID_INPUT', 'Image analysis requires bounded normalized private image data and valid frame timestamps.', false);
      }
      parts.push(textPart(`Frame ${index}${frame.atSeconds === null ? '' : ` at ${frame.atSeconds} seconds`}; unverified visual evidence.`));
      parts.push(provider === 'gemini' ? { inlineData: { mimeType: matched![1], data: encoded } } : { type: 'image_url', image_url: { url: frame.dataUrl } });
    });
    if (input.images.length) content = parts;
  }
  if (input.video) {
    if (provider !== 'meta') throw new ProviderError('UNSUPPORTED_MEDIA', 'Native video analysis requires the current Meta provider.', false);
    const dataUrl = input.video.dataUrl;
    const prefix = 'data:video/mp4;base64,';
    const encoded = typeof dataUrl === 'string' && dataUrl.startsWith(prefix) ? dataUrl.slice(prefix.length) : '';
    if (!encoded || encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
      throw new ProviderError('INVALID_INPUT', 'Video analysis requires a normalized MP4 data URL.', false);
    }
    content = [{ type: 'text', text: input.message }, { type: 'video_url', video_url: { url: dataUrl } }];
  }
  try {
    if (provider === 'gemini') {
      const parts = typeof content === 'string' ? [{text: content}] : content;
      return JSON.stringify({ systemInstruction: { parts: [{ text: input.system }] }, contents: [{ role: 'user', parts }],
        generationConfig: { maxOutputTokens: maxCompletionTokens, responseMimeType: 'application/json', responseJsonSchema: geminiSchema(input.schema) } });
    }
    return JSON.stringify({
      model,
      messages: [{ role: 'system', content: input.system }, { role: 'user', content }],
      max_completion_tokens: maxCompletionTokens,
      stream: false,
      ...(!legacy ? { reasoning_effort: 'low', store: false } : {}),
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'disaster_triage', ...(!legacy ? { strict: true } : {}), schema: input.schema },
      },
    });
  } catch {
    throw new ProviderError('INVALID_INPUT', 'The AI analysis input could not be encoded.', false);
  }
}

export function createProvider(config: ProviderConfig = {}): AIProvider {
  const name = config.provider ?? 'meta';
  if (name !== 'meta' && name !== 'llama' && name !== 'gemini') throw new ConfigError('INVALID_CONFIG', 'Select a supported AI provider.');
  const baseUrl = config.baseUrl ?? BASE_URLS[name];
  if (baseUrl !== BASE_URLS[name]) throw new ConfigError('INVALID_CONFIG', 'The AI endpoint must match the selected official provider.');
  const model = config.model?.trim() || DEFAULT_MODELS[name];
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/.test(model) || name === 'gemini' && !/^gemini-[A-Za-z0-9.-]+$/.test(model)) throw new ConfigError('INVALID_CONFIG', 'The AI model configuration is invalid.');
  const timeoutMs = config.timeoutMs ?? 60_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2_147_483_647) throw new ConfigError('INVALID_CONFIG', 'The AI timeout must be a positive supported duration.');
  const maxCompletionTokens = config.maxCompletionTokens ?? 4096;
  if (!Number.isSafeInteger(maxCompletionTokens) || maxCompletionTokens <= 0) throw new ConfigError('INVALID_CONFIG', 'The AI output budget must be a positive integer.');
  const apiKey = config.apiKey?.trim();
  if (apiKey && /[\r\n\0]/.test(apiKey)) throw new ConfigError('INVALID_CONFIG', 'The AI credential configuration is invalid.');
  const transport = config.fetch ?? globalThis.fetch;
  const legacy = name === 'llama';

  return {
    name, model, configured: Boolean(apiKey), supportsVideo: name === 'meta',
    async generate(input): Promise<ProviderResponse> {
      if (!apiKey) throw new ConfigError('NOT_CONFIGURED', 'AI analysis is not configured. Set a server-side API key to enable it.');
      if (input.signal?.aborted) throw new ProviderError('ABORTED', 'The AI analysis was cancelled.', false);
      const body = prepareBody(input, name, model, maxCompletionTokens);
      const started = performance.now();
      const controller = new AbortController();
      let timedOut = false;
      const abortError = () => timedOut
        ? new ProviderError('TIMEOUT', 'The AI provider did not respond before the deadline.', true)
        : new ProviderError('ABORTED', 'The AI analysis was cancelled.', false);
      const relayAbort = () => controller.abort();
      const deadline = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
      let rejectAborted: () => void = () => {};
      const aborted = new Promise<never>((_resolve, reject) => {
        rejectAborted = () => reject(abortError());
        controller.signal.addEventListener('abort', rejectAborted, { once: true });
      });
      input.signal?.addEventListener('abort', relayAbort, { once: true });
      if (input.signal?.aborted) relayAbort();

      const request = async (): Promise<ProviderResponse> => {
        const endpoint = name === 'gemini' ? `${baseUrl}/models/${model}:generateContent` : `${baseUrl}/chat/completions`;
        const response = await transport(endpoint, {
          method: 'POST', redirect: 'error',
          headers: { ...(name === 'gemini' ? { 'x-goog-api-key': apiKey } : { Authorization: `Bearer ${apiKey}` }), 'Content-Type': 'application/json' },
          body, signal: controller.signal,
        });
        if (!response.ok) {
          void response.body?.cancel().catch(() => undefined);
          const retryable = [408, 409, 425, 429].includes(response.status) || response.status >= 500;
          throw new ProviderError('UPSTREAM_ERROR', 'The AI provider could not complete this analysis.', retryable, response.status);
        }
        let payload: unknown;
        try { payload = await boundedJson(response,1_048_576,controller.signal); }
        catch(error) {
          if(error instanceof ResponseTooLarge)throw new ProviderError('RESPONSE_TOO_LARGE','The AI response exceeded its byte limit. Manual review is available.',false);
          throw invalidResponse();
        }
        const decoded = name === 'gemini' ? decodeGemini(payload) : decodeResponse(payload, legacy);
        const version = 'model' in decoded && typeof decoded.model === 'string' && decoded.model ? decoded.model : model;
        const reportedModel = isObject(payload) ? (name === 'gemini' ? payload.modelVersion : payload.model) : null;
        const modelVersion = typeof reportedModel === 'string' && /^[\w.-][\w./-]{0,127}$/.test(reportedModel) ? reportedModel : undefined;
        return { ...decoded, model: version, modelVersion, latencyMs: Math.max(0, performance.now() - started) };
      };
      try {
        return await Promise.race([request(), aborted]);
      } catch (error) {
        if (controller.signal.aborted) throw abortError();
        if (error instanceof ProviderError) throw error;
        throw new ProviderError('NETWORK_ERROR', 'The AI provider could not be reached.', true);
      } finally {
        clearTimeout(deadline);
        input.signal?.removeEventListener('abort', relayAbort);
        controller.signal.removeEventListener('abort', rejectAborted);
      }
    },
  };
}
