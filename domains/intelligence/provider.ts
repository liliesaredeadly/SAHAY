import {env as serverEnvironment} from 'node:process';
import {ConfigError, createProvider} from '../../packages/core/src/provider';
export { createProvider, ProviderError, ConfigError } from '../../packages/core/src/provider';
export type { ProviderConfig } from '../../packages/core/src/provider';
export type { AIProvider, ProviderInput, ProviderResponse, ProviderImage } from '../../packages/core/src/types';

/** Called only by server entry points. Keys are scoped to their issuing provider. */
export function configuredProvider(env: Record<string, string | undefined> = serverEnvironment) {
  const provider = env.AI_PROVIDER?.trim() || 'meta';
  if (provider === 'gemini') return createProvider({provider, apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL, timeoutMs: 45_000});
  if (provider === 'meta') return createProvider({provider, apiKey: env.MODEL_API_KEY, model: env.META_MODEL, baseUrl: env.META_API_BASE_URL, timeoutMs: 45_000});
  if (provider === 'llama') return createProvider({provider, apiKey: env.LLAMA_API_KEY, model: env.LLAMA_MODEL, baseUrl: env.LLAMA_API_BASE_URL, timeoutMs: 45_000});
  throw new ConfigError('INVALID_CONFIG', 'AI_PROVIDER must select gemini, meta, or llama.');
}
