import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import multipart from '@fastify/multipart';
import staticFiles from '@fastify/static';
import { z } from 'zod';
import { randomBytes, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rm, stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { join, resolve, basename } from 'node:path';
import type { OutgoingHttpHeaders } from 'node:http';
import { maskPii } from '../../../packages/core/src/pipeline';
import type { IntakeInput, ReviewAction } from '../../../packages/core/src/types';
import { createStore, type Store } from './store';
import { createStorage, type Storage } from './storage';
import { MAX_VIDEO_BYTES, MAX_VIDEO_SECONDS } from './media';
import { loadConfig, type Config } from './config';
import { AppError } from './errors';
import { startWorker } from '../../worker/src/worker';

declare module 'fastify' { interface FastifyRequest {sessionId:string} }
const intakeSchema=z.object({message:z.string().trim().min(1).max(2000),reportedLocation:z.string().trim().max(160).nullish(),idempotencyKey:z.string().max(128).optional()}).strict();
const nullableText=z.string().trim().max(500).nullable();
const assessmentSchema=z.object({priority:z.enum(['critical','high','medium','low']),location:nullableText,people:z.number().int().nonnegative().max(1000000).nullable(),injuries:nullableText,resources:z.array(z.string().trim().min(1).max(100)).max(20).nullable(),reason:z.string().trim().min(1).max(1000)}).strict();
const actionSchema=z.object({action:z.enum(['confirm','edit','reject','undo','save','note','verify_location']),version:z.number().int().positive(),assessment:assessmentSchema.optional(),reason:z.string().trim().max(500).optional(),note:z.string().trim().max(1000).optional(),saved:z.boolean().optional(),location:z.object({label:z.string().trim().min(1).max(160),lat:z.number().min(-90).max(90),lng:z.number().min(-180).max(180)}).strict().optional()}).strict();
const idSchema=z.string().uuid();
function cleanInput(input:IntakeInput):IntakeInput{return {...input,message:maskPii(input.message),reportedLocation:input.reportedLocation?maskPii(input.reportedLocation):null};}
function safeText(text:string){return maskPii(text);}
function idFrom(request:{params:unknown}){return idSchema.parse((request.params as {id:string}).id);}
export async function buildApp(overrides:Partial<Config>={}):Promise<FastifyInstance>{
  const config=await loadConfig(overrides),store=await createStore({dataDir:config.dataDir,databaseUrl:config.databaseUrl}),storage=createStorage({dataDir:config.dataDir,s3:config.s3});
  const app:FastifyInstance=Fastify({bodyLimit:256*1024,logger:false,requestTimeout:120000,connectionTimeout:15000,trustProxy:false});
  app.decorateRequest('sessionId','');
  await app.register(cookie,{secret:config.sessionSecret});
  await app.register(helmet,{contentSecurityPolicy:{directives:{defaultSrc:["'self'"],scriptSrc:["'self'"],styleSrc:["'self'","'unsafe-inline'"],imgSrc:["'self'",'data:','blob:'],mediaSrc:["'self'",'blob:'],connectSrc:["'self'"],objectSrc:["'none'"],frameAncestors:["'none'"],upgradeInsecureRequests:config.production?[]:null}}});
  await app.register(rateLimit,{global:false,max:120,timeWindow:'1 minute',hook:'preHandler',keyGenerator:request=>request.sessionId||request.ip});
  await app.register(multipart,{limits:{fileSize:MAX_VIDEO_BYTES,files:1,fields:4,parts:5,fieldSize:4000},throwFileSizeLimit:true});
  const allowedOrigins=new Set([config.appOrigin]);
  if(!config.production)['http://127.0.0.1:5173','http://localhost:5173','http://127.0.0.1:3001','http://localhost:3001'].forEach(origin=>allowedOrigins.add(origin));
  app.addHook('onRequest',async(request,reply)=>{
    if(!request.url.startsWith('/api/')||request.url==='/api/health')return;
    if(!['GET','HEAD','OPTIONS'].includes(request.method)&&request.headers.origin&&!allowedOrigins.has(request.headers.origin))throw new AppError('ORIGIN_REJECTED','This origin is not allowed.',403);
    const signed=request.cookies.sahay_session,verified=signed?request.unsignCookie(signed):null;
    let sessionId=verified?.valid?verified.value:null;
    if(!sessionId||!await store.sessionValid(sessionId)){
      sessionId=randomBytes(24).toString('base64url');await store.ensureSession(sessionId);
      reply.setCookie('sahay_session',sessionId,{signed:true,httpOnly:true,secure:config.production,sameSite:'strict',path:'/',maxAge:86400});
    }
    request.sessionId=sessionId;
    reply.header('Cache-Control','no-store');
  });
  app.setErrorHandler((error,request,reply)=>{
    if(error instanceof AppError)return reply.code(error.status).send({error:{code:error.code,message:error.message}});
    if(error instanceof z.ZodError)return reply.code(400).send({error:{code:'VALIDATION_ERROR',message:'Check the submitted fields and limits.'}});
    const failure=error as {code?:string;statusCode?:number};
    if(failure.code==='FST_REQ_FILE_TOO_LARGE'||failure.code==='FST_ERR_CTP_BODY_TOO_LARGE')return reply.code(413).send({error:{code:'PAYLOAD_TOO_LARGE',message:'This upload or request exceeds the allowed size.'}});
    const status=failure.statusCode&&failure.statusCode<500?failure.statusCode:500;
    return reply.code(status).send({error:{code:status===429?'RATE_LIMITED':'REQUEST_FAILED',message:status===429?'Too many requests. Please retry shortly.':status<500?'The request could not be accepted.':'The server could not complete this request. Please retry.'}});
  });
  const getReport=async(sessionId:string,id:string)=>{const report=await store.getReport(sessionId,id);if(!report)throw new AppError('NOT_FOUND','Report not found.',404);return report;};
  app.get('/api/health',async()=>({ok:true,prototype:true}));
  app.get('/api/status',async()=>({ai:{configured:config.provider.configured,provider:config.provider.name,model:config.provider.model,supportsVideo:config.provider.supportsVideo},storage:storage.kind,database:store.kind,queue:config.redisUrl?'redis':'database',prototype:true,maxVideoBytes:MAX_VIDEO_BYTES,maxVideoSeconds:MAX_VIDEO_SECONDS}));
  app.get('/api/reports',async request=>{
    const query=z.object({filter:z.enum(['all','critical','high','medium','low','needs_verification','unassessed','video','saved','reviewed','missing_location']).optional(),search:z.string().max(200).optional(),cursor:z.string().max(1000).optional(),limit:z.coerce.number().int().min(1).max(100).optional()}).parse(request.query);
    return store.listReports(request.sessionId,query);
  });
  app.get('/api/reports/:id',async request=>({report:await getReport(request.sessionId,idFrom(request))}));
  app.post('/api/reports',{config:{rateLimit:{max:40,timeWindow:'1 minute'}}},async(request,reply)=>{
    const input=intakeSchema.parse(request.body),header=request.headers['idempotency-key'];
    if(typeof header==='string')input.idempotencyKey=z.string().min(1).max(128).parse(header);
    return reply.code(202).send({report:await store.createReport(request.sessionId,cleanInput(input))});
  });
  app.post('/api/reports/bulk',{config:{rateLimit:{max:5,timeWindow:'1 minute'}}},async(request,reply)=>{
    const {messages}=z.object({messages:z.array(z.unknown()).min(1).max(100)}).strict().parse(request.body);
    const reports=[],errors:Array<{index:number;message:string}>=[];let index=0;const header=request.headers['idempotency-key'];const batch=typeof header==='string'?z.string().max(100).parse(header):randomUUID();
    for(const message of messages){const parsed=intakeSchema.safeParse({message});if(!parsed.success)errors.push({index,message:'Message must contain 1–2,000 characters.'});else reports.push(await store.createReport(request.sessionId,cleanInput({...parsed.data,idempotencyKey:batch+'/'+index})));index++;}
    if(!reports.length)throw new AppError('NO_VALID_REPORTS','No valid messages were provided.');
    return reply.code(202).send({reports,errors});
  });
  app.post('/api/reports/video',{config:{rateLimit:{max:8,timeWindow:'1 minute'}}},async(request,reply)=>{
    const idempotency=typeof request.headers['idempotency-key']==='string'?z.string().max(128).parse(request.headers['idempotency-key']):undefined;
    const existing=await store.byIdempotency(request.sessionId,idempotency);if(existing)return reply.code(202).send({report:existing});
    const directory=join(config.dataDir,'tmp');await mkdir(directory,{recursive:true});
    const path=join(directory,randomUUID()+'.upload');let fileFound=false,fileName='video',caption='',location='',mime='application/octet-stream',bytes=0;
    try{
      for await(const part of request.parts()){
        if(part.type==='file'){
          if(part.fieldname!=='file'||fileFound)throw new AppError('INVALID_UPLOAD','Choose one video file.');
          fileFound=true;fileName=basename(part.filename).replace(/[^\p{L}\p{N} ._-]/gu,'').slice(0,120)||'video';mime=part.mimetype;
          if(!['video/mp4','video/webm','video/ogg','application/octet-stream'].includes(mime))throw new AppError('INVALID_MEDIA','Choose an MP4, WebM, or Ogg video.');
          await pipeline(part.file,createWriteStream(path,{flags:'wx',mode:0o600}));
          if(part.file.truncated)throw new AppError('PAYLOAD_TOO_LARGE','Video exceeds 25 MiB.',413);
          bytes=(await stat(path)).size;if(!bytes)throw new AppError('INVALID_MEDIA','The video file is empty.');
        }else if(part.fieldname==='caption')caption=z.string().max(2000).parse(part.value).trim();
        else if(part.fieldname==='reportedLocation')location=z.string().max(160).parse(part.value).trim();
      }
      if(!fileFound)throw new AppError('FILE_REQUIRED','Select a video to upload.');
      // A cheap signature gate rejects obvious disguises before acknowledging.
      const file=await import('node:fs/promises').then(fs=>fs.open(path,'r'));const signature=Buffer.alloc(16);await file.read(signature,0,16,0);await file.close();
      const plausible=signature.subarray(4,8).toString()==='ftyp'||signature.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3]))||signature.subarray(0,4).toString()==='OggS';
      if(!plausible)throw new AppError('INVALID_MEDIA','This file does not contain a supported video container.');
      const key='raw/'+randomUUID()+'.upload';await storage.putFile(key,path,'application/octet-stream');
      try{
        const mediaId=randomUUID();
        const report=await store.createReport(request.sessionId,cleanInput({message:caption,reportedLocation:location||null,idempotencyKey:idempotency}),{id:mediaId,status:'pending',fileName:safeText(fileName),mime,bytes,durationSeconds:null,url:null,error:null},key);
        if(report.media?.id!==mediaId)await storage.delete(key).catch(()=>{});
        return reply.code(202).send({report});
      }catch(error){await storage.delete(key).catch(()=>{});throw error;}
    }finally{await rm(path,{force:true}).catch(()=>{});}
  });
  app.post('/api/reports/:id/actions',async request=>{
    const parsed=actionSchema.parse(request.body) as ReviewAction;
    if(parsed.note)parsed.note=safeText(parsed.note);if(parsed.reason)parsed.reason=safeText(parsed.reason);
    if(parsed.assessment){parsed.assessment.reason=safeText(parsed.assessment.reason);if(parsed.assessment.location)parsed.assessment.location=safeText(parsed.assessment.location);if(parsed.assessment.injuries)parsed.assessment.injuries=safeText(parsed.assessment.injuries);if(parsed.assessment.resources)parsed.assessment.resources=parsed.assessment.resources.map(safeText);}
    if(parsed.location)parsed.location.label=safeText(parsed.location.label);
    return {report:await store.review(request.sessionId,idFrom(request),parsed)};
  });
  app.post('/api/reports/:id/retry',async(request,reply)=>{const {version}=z.object({version:z.number().int().positive()}).strict().parse(request.body);return reply.code(202).send({report:await store.retryReport(request.sessionId,idFrom(request),version)});});
  app.get('/api/reports/:id/audit',async request=>({events:await store.audit(request.sessionId,idFrom(request))}));
  app.get('/api/reports/:id/media',async(request,reply)=>{
    const id=idFrom(request),report=await getReport(request.sessionId,id),keys=await store.rawMedia(request.sessionId,id);
    if(report.media?.status!=='ready'||!keys?.readyKey)throw new AppError('NOT_FOUND','A validated video is not available.',404);
    const media=await storage.open(keys.readyKey,request.headers.range);
    reply.code(media.status).headers({'Content-Type':'video/mp4','Content-Length':media.end-media.start+1,'Accept-Ranges':'bytes','Cache-Control':'private, no-store','Content-Disposition':'inline; filename="incident-video.mp4"','X-Content-Type-Options':'nosniff'});
    if(media.status===206)reply.header('Content-Range','bytes '+media.start+'-'+media.end+'/'+media.total);
    return reply.send(media.body);
  });
  app.post('/api/groups',async request=>{const {reportIds}=z.object({reportIds:z.array(z.string().uuid()).min(2).max(10)}).strict().parse(request.body);return store.confirmGroup(request.sessionId,reportIds);});
  app.get('/api/locations',async request=>{const page=await store.listReports(request.sessionId,{limit:100});return {locations:page.reports.filter(report=>report.verifiedLocation).map(report=>({reportId:report.id,...report.verifiedLocation}))};});
  app.post('/api/simulate',{config:{rateLimit:{max:3,timeWindow:'1 minute'}}},async request=>{
    const messages=['Haroa Primary School ki chhat par 6 log phase hain. Pani badh raha hai. Need boat urgently.','amra 4 jon chhade atke achi, jol barche, boat lagbe','Basirhat Ward 7 — two people injured, need medical help.','Power line down near Haroa Road. Cannot tell if it is live. Exact spot not clear.','At the Sandeshkhali school shelter, 40 people need drinking water. Supplies have run out.','Are the roads open now? Can anyone share the latest road status?'];
    const reports=[];for(let i=0;i<messages.length;i++)reports.push(await store.createReport(request.sessionId,{message:messages[i],idempotencyKey:'simulation/v1/'+i}));return {reports};
  });
  app.get('/api/trust',async()=>{
    try{return JSON.parse(await readFile(resolve('eval/results.json'),'utf8'));}
    catch{return {dataset:'Sahay labelled synthetic reports',samples:28,checks:[],modelEvaluation:{status:'not_run',model:null,accuracy:null,hallucinationRate:null}};}
  });
  const streams=new Set<ReturnType<typeof setInterval>>();
  app.get('/api/events',async(request,reply)=>{
    const headers:OutgoingHttpHeaders={};for(const [name,value] of Object.entries(reply.getHeaders()))if(value!==undefined)headers[name]=Array.isArray(value)?value.map(String):String(value);
    reply.hijack();reply.raw.writeHead(200,{...headers,'Content-Type':'text/event-stream','Cache-Control':'no-store','Connection':'keep-alive','X-Accel-Buffering':'no'});
    let latest=-1,busy=false;const expires=Date.now()+86400000;
    const send=async()=>{if(busy||reply.raw.destroyed)return;busy=true;try{if(Date.now()>expires||!await store.sessionValid(request.sessionId)){reply.raw.end();return;}const revision=await store.revision(request.sessionId);if(revision!==latest){latest=revision;reply.raw.write('id: '+revision+'\nevent: reports\ndata: '+JSON.stringify({revision})+'\n\n');}else reply.raw.write(': heartbeat\n\n');}catch{reply.raw.end();}finally{busy=false;}};
    const timer=setInterval(send,2500);streams.add(timer);reply.raw.on('close',()=>{clearInterval(timer);streams.delete(timer);});await send();
  });
  let worker:Awaited<ReturnType<typeof startWorker>>|undefined;
  if(config.runWorker)worker=await startWorker({store,storage,config});
  const cleanup=setInterval(async()=>{try{for(const row of await store.expiredMedia()){if(row.raw_key)await storage.delete(row.raw_key).catch(()=>{});if(row.ready_key)await storage.delete(row.ready_key).catch(()=>{});}await store.cleanupExpired();}catch{/* Retry cleanup on the next interval. */}},60000);cleanup.unref();
  app.addHook('onClose',async()=>{clearInterval(cleanup);streams.forEach(clearInterval);await worker?.close();await store.close();});
  const webRoot=resolve('apps/web/dist');
  try{await stat(join(webRoot,'index.html'));await app.register(staticFiles,{root:webRoot,prefix:'/',index:'index.html',wildcard:false});app.setNotFoundHandler((request,reply)=>request.url.startsWith('/api/')?reply.code(404).send({error:{code:'NOT_FOUND',message:'Route not found.'}}):reply.sendFile('index.html'));}catch{/* Vite serves the frontend during development. */}
  (app as any).sahay={store,storage,config};
  return app;
}
