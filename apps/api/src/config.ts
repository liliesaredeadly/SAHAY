import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import type { AIProvider } from '../../../packages/core/src/types';
import { createProvider } from '../../../packages/core/src/provider';
export interface Config {
  dataDir:string; databaseUrl?:string; redisUrl?:string;
  sessionSecret:string; production:boolean; appOrigin:string; port:number; host:string;
  runWorker:boolean; workerConcurrency:number; maxAiCalls:number; provider:AIProvider;
  s3?:{endpoint?:string;region:string;bucket:string;accessKeyId:string;secretAccessKey:string;forcePathStyle?:boolean};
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
  const provider=overrides.provider??createProvider({provider:process.env.AI_PROVIDER==='llama'?'llama':'meta',apiKey:process.env.MODEL_API_KEY||process.env.LLAMA_API_KEY,model:process.env.META_MODEL,baseUrl:process.env.META_API_BASE_URL,timeoutMs:Number(process.env.AI_TIMEOUT_MS)||45000,maxCompletionTokens:Number(process.env.AI_MAX_COMPLETION_TOKENS)||4096});
  const s3=process.env.S3_BUCKET?{endpoint:process.env.S3_ENDPOINT||undefined,region:process.env.S3_REGION||'auto',bucket:process.env.S3_BUCKET,accessKeyId:process.env.S3_ACCESS_KEY_ID||'',secretAccessKey:process.env.S3_SECRET_ACCESS_KEY||'',forcePathStyle:process.env.S3_FORCE_PATH_STYLE==='true'}:undefined;
  return {...overrides,dataDir,sessionSecret,production,provider,s3:overrides.s3??s3,databaseUrl:(overrides.databaseUrl??process.env.DATABASE_URL)||undefined,redisUrl:(overrides.redisUrl??process.env.REDIS_URL)||undefined,appOrigin:overrides.appOrigin||process.env.APP_ORIGIN||'http://127.0.0.1:5173',port:overrides.port??Number(process.env.PORT||3001),host:overrides.host||process.env.HOST||(production?'0.0.0.0':'127.0.0.1'),runWorker:overrides.runWorker??process.env.RUN_WORKER!=='false',workerConcurrency:Math.max(1,Math.min(4,overrides.workerConcurrency??Number(process.env.WORKER_CONCURRENCY||2))),maxAiCalls:Math.max(1,Number(process.env.AI_MAX_CALLS||1000))};
}
