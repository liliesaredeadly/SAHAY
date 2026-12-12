import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import type { AIProvider } from '../../../packages/core/src/types';
import { ConfigError, createProvider } from '../../../packages/core/src/provider';
import {effectiveAiLimit} from '../../../domains/intelligence/budget';
export interface Config {
  dataDir:string; databaseUrl?:string; redisUrl?:string;
  sessionSecret:string; production:boolean; appOrigin:string; port:number; host:string;
  runWorker:boolean; workerConcurrency:number; aiRequestsPerMinute:number; maxAiCalls:number; provider:AIProvider;
  s3?:{endpoint?:string;region:string;bucket:string;accessKeyId:string;secretAccessKey:string;forcePathStyle?:boolean};
}
function wholeNumber(value: string | number | undefined, fallback: number, maximum = Number.MAX_SAFE_INTEGER) {
  if (value === undefined || (typeof value === 'string' && !value.trim())) return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(1, Math.min(maximum, Math.trunc(number))) : fallback;
}

function configuredProvider(): AIProvider {
  const provider = process.env.AI_PROVIDER?.trim() || 'meta';
  const limits = {timeoutMs: Number(process.env.AI_TIMEOUT_MS) || 45000, maxCompletionTokens: Number(process.env.AI_MAX_COMPLETION_TOKENS) || 4096};
  if (provider === 'gemini') return createProvider({...limits, provider, apiKey: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL});
  if (provider === 'meta') return createProvider({...limits, provider, apiKey: process.env.MODEL_API_KEY, model: process.env.META_MODEL, baseUrl: process.env.META_API_BASE_URL});
  if (provider === 'llama') return createProvider({...limits, provider, apiKey: process.env.LLAMA_API_KEY, model: process.env.LLAMA_MODEL, baseUrl: process.env.LLAMA_API_BASE_URL});
  throw new ConfigError('INVALID_CONFIG', 'AI_PROVIDER must select gemini, meta, or llama.');
}

export async function loadConfig(overrides:Partial<Config>={}):Promise<Config>{
  const dataDir=resolve(overrides.dataDir||process.env.DATA_DIR||'.data');await mkdir(dataDir,{recursive:true});
  const production=overrides.production??process.env.NODE_ENV==='production';
  let sessionSecret=overrides.sessionSecret||process.env.SESSION_SECRET;
  if(!sessionSecret){
    if(production)throw Error('SESSION_SECRET must be configured for production.');
    const path=join(dataDir,'session.secret');
    try{sessionSecret=await readFile(path,'utf8');}
    catch{sessionSecret=randomBytes(48).toString('base64url');try{await writeFile(path,sessionSecret,{mode:0o600,flag:'wx'});}catch{sessionSecret=await readFile(path,'utf8');}}
  }
  if(sessionSecret.length<32)throw Error('SESSION_SECRET must contain at least 32 characters.');
  const provider=overrides.provider??configuredProvider();
  const s3=process.env.S3_BUCKET?{endpoint:process.env.S3_ENDPOINT||undefined,region:process.env.S3_REGION||'auto',bucket:process.env.S3_BUCKET,accessKeyId:process.env.S3_ACCESS_KEY_ID||'',secretAccessKey:process.env.S3_SECRET_ACCESS_KEY||'',forcePathStyle:process.env.S3_FORCE_PATH_STYLE==='true'}:undefined;
  return {
    ...overrides, dataDir, sessionSecret, production, provider, s3: overrides.s3 ?? s3,
    databaseUrl: (overrides.databaseUrl ?? process.env.DATABASE_URL) || undefined,
    redisUrl: (overrides.redisUrl ?? process.env.REDIS_URL) || undefined,
    appOrigin: overrides.appOrigin || process.env.APP_ORIGIN || 'http://127.0.0.1:5173',
    port: overrides.port ?? Number(process.env.PORT || 3001),
    host: overrides.host || process.env.HOST || (production ? '0.0.0.0' : '127.0.0.1'),
    runWorker: overrides.runWorker ?? process.env.RUN_WORKER !== 'false',
    workerConcurrency: wholeNumber(overrides.workerConcurrency ?? process.env.WORKER_CONCURRENCY, 2, 4),
    aiRequestsPerMinute: wholeNumber(overrides.aiRequestsPerMinute ?? process.env.AI_RPM, 12),
    maxAiCalls: effectiveAiLimit({AI_MAX_CALLS:overrides.maxAiCalls===undefined?process.env.AI_MAX_CALLS:String(overrides.maxAiCalls)})??0,
  };
}
