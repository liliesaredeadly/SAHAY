import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {loadConfig} from './config';

let dataDir: string;
const baseConfig = {sessionSecret: 'fixture-session-secret-for-worker-settings'};

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'sahay-legacy-config-'));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await rm(dataDir, {recursive: true, force: true});
});

it('preserves processing and the AI budget when worker settings are malformed', async () => {
  vi.stubEnv('WORKER_CONCURRENCY', 'two');
  vi.stubEnv('AI_RPM', 'unlimited');
  vi.stubEnv('AI_MAX_CALLS', 'Infinity');

  const config = await loadConfig({...baseConfig, dataDir});

  expect(config).toMatchObject({workerConcurrency: 2, aiRequestsPerMinute: 12, maxAiCalls: 0});
});

it('honors explicit call limits and uses whole numbers for concurrency and request rates', async () => {
  vi.stubEnv('WORKER_CONCURRENCY', '8');
  vi.stubEnv('AI_RPM', '17.9');
  vi.stubEnv('AI_MAX_CALLS', '1000');

  const config = await loadConfig({...baseConfig, dataDir, maxAiCalls: 25});

  expect(config).toMatchObject({workerConcurrency: 4, aiRequestsPerMinute: 17, maxAiCalls: 25});
});

it.each([
  ['meta', 'muse-spark-fixture', 'https://api.meta.ai/v1/chat/completions', {Authorization: 'Bearer fixture-meta-key'}],
  ['llama', 'Llama-fixture', 'https://api.llama.com/v1/chat/completions', {Authorization: 'Bearer fixture-llama-key'}],
  ['gemini', 'gemini-fixture', 'https://generativelanguage.googleapis.com/v1beta/models/gemini-fixture:generateContent', {'x-goog-api-key': 'fixture-gemini-key'}],
] as const)('uses the selected %s provider configuration without another provider\'s key', async (name, model, endpoint, headers) => {
  vi.stubEnv('AI_PROVIDER', name);
  vi.stubEnv('MODEL_API_KEY', 'fixture-meta-key');
  vi.stubEnv('META_MODEL', 'muse-spark-fixture');
  vi.stubEnv('META_API_BASE_URL', 'https://api.meta.ai/v1');
  vi.stubEnv('LLAMA_API_KEY', 'fixture-llama-key');
  vi.stubEnv('LLAMA_MODEL', 'Llama-fixture');
  vi.stubEnv('LLAMA_API_BASE_URL', 'https://api.llama.com/v1');
  vi.stubEnv('GEMINI_API_KEY', 'fixture-gemini-key');
  vi.stubEnv('GEMINI_MODEL', 'gemini-fixture');
  vi.stubEnv('AI_MAX_COMPLETION_TOKENS', '1234');
  const transport = vi.fn<typeof fetch>(async () => new Response(null, {status: 418}));
  vi.stubGlobal('fetch', transport);

  const {provider} = await loadConfig({...baseConfig, dataDir});

  expect(provider).toMatchObject({name, model, configured: true});
  await expect(provider.generate({system: 'Extract needs.', message: 'Need water.', schema: {type: 'object'}}))
    .rejects.toMatchObject({status: 418});
  const [url, options] = transport.mock.calls[0];
  expect(url).toBe(endpoint);
  expect(options?.headers).toEqual({...headers, 'Content-Type': 'application/json'});
  const body = JSON.parse(String(options?.body));
  if (name === 'gemini') expect(body.generationConfig.maxOutputTokens).toBe(1234);
  else expect(body).toMatchObject({model, max_completion_tokens: 1234});
});

it.each([
  ['meta', 'MODEL_API_KEY'],
  ['llama', 'LLAMA_API_KEY'],
  ['gemini', 'GEMINI_API_KEY'],
])('leaves %s unconfigured when only other providers have credentials', async (name, key) => {
  vi.stubEnv('AI_PROVIDER', name);
  vi.stubEnv('MODEL_API_KEY', 'fixture-meta-key');
  vi.stubEnv('LLAMA_API_KEY', 'fixture-llama-key');
  vi.stubEnv('GEMINI_API_KEY', 'fixture-gemini-key');
  vi.stubEnv('META_API_BASE_URL', undefined);
  vi.stubEnv('LLAMA_API_BASE_URL', undefined);
  vi.stubEnv(key, undefined);

  const {provider} = await loadConfig({...baseConfig, dataDir});

  expect(provider).toMatchObject({name, configured: false});
});

it('rejects an unknown AI provider instead of silently selecting Meta', async () => {
  vi.stubEnv('AI_PROVIDER', 'typo');

  await expect(loadConfig({...baseConfig, dataDir})).rejects.toMatchObject({code: 'INVALID_CONFIG'});
});
