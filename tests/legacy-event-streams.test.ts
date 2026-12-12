import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect,it} from 'vitest';
import {buildApp} from '../apps/api/src/app';
it('rejects a sixth actual session stream before hijack and closes all sockets on shutdown',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'sahay-sse-fixture-'));
 const app=await buildApp({dataDir:directory,sessionSecret:'synthetic-local-stream-fixture-secret-32-characters',runWorker:false,
  provider:{name:'fixture',model:'fixture',configured:false,supportsVideo:false,generate:async()=>{throw Error('Offline fixture');}}});
 const streams:Response[]=[];
 try {
  const origin=await app.listen({host:'127.0.0.1',port:0});
  const session=await fetch(origin+'/api/status',{signal:AbortSignal.timeout(5000)});
  const cookie=session.headers.get('set-cookie')!.split(';')[0];await session.arrayBuffer();
  for(let i=0;i<5;i++)streams.push(await fetch(origin+'/api/events',{headers:{cookie},signal:AbortSignal.timeout(10_000)}));
  expect(streams.every(s=>s.status===200)).toBe(true);
  const blocked=await fetch(origin+'/api/events',{headers:{cookie},signal:AbortSignal.timeout(5000)});
  expect(blocked.status).toBe(429);expect(blocked.headers.get('content-type')).toMatch(/json/);await blocked.arrayBuffer();
  await app.close();
  for(const stream of streams)await stream.body?.cancel();
 }finally{await Promise.allSettled(streams.map(s=>s.body?.cancel()));await app.close();await rm(directory,{recursive:true,force:true});}
},25_000);
