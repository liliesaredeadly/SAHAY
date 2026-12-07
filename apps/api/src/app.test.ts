import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from './app';
import type { FastifyInstance } from 'fastify';
describe('session-private HTTP application',()=>{
  let app:FastifyInstance,directory:string;
  beforeEach(async()=>{
    directory=await mkdtemp(join(tmpdir(),'sahay-api-'));
    app=await buildApp({dataDir:directory,sessionSecret:'test-secret-with-more-than-thirty-two-characters',runWorker:false,provider:{name:'fixture',model:'fixture',configured:false,supportsVideo:true,generate:async()=>{throw Error('not configured');}}});
    await app.ready();
  });
  afterEach(async()=>{await app?.close();await rm(directory,{recursive:true,force:true});});
  async function session(){const response=await app.inject({method:'GET',url:'/api/status'});return String(response.headers['set-cookie']).split(';')[0];}
  it('durably accepts text and exposes no provider credentials',async()=>{
    const cookie=await session();
    const response=await app.inject({method:'POST',url:'/api/reports',headers:{cookie,'idempotency-key':'a'},payload:{message:'Hum 6 log chhat pe phase hain. Call 9876543210.'}});
    expect(response.statusCode).toBe(202);
    const report=response.json().report;
    expect(report.message).not.toContain('9876543210');
    expect(report.priority).toBe('unassessed');
    expect(report.extraction).toBeNull();
    const other=await app.inject({method:'GET',url:'/api/reports/'+report.id,headers:{cookie:await session()}});
    expect(other.statusCode).toBe(404);
    expect(JSON.stringify((await app.inject({url:'/api/status',headers:{cookie}})).json())).not.toMatch(/secret|apiKey|MODEL_API_KEY/);
  });
  it('rejects cross-origin writes and oversized bulk input',async()=>{
    const cookie=await session();
    const attack=await app.inject({method:'POST',url:'/api/reports',headers:{cookie,origin:'https://evil.example'},payload:{message:'Help'}});
    expect(attack.statusCode).toBe(403);
    const bulk=await app.inject({method:'POST',url:'/api/reports/bulk',headers:{cookie},payload:{messages:Array.from({length:101},()=> 'Help')}});
    expect(bulk.statusCode).toBe(400);
  });
  it('uses optimistic concurrency and leaves missing location unverified',async()=>{
    const cookie=await session();
    const report=(await app.inject({method:'POST',url:'/api/reports',headers:{cookie},payload:{message:'Need boat'}})).json().report;
    const edit=await app.inject({method:'POST',url:'/api/reports/'+report.id+'/actions',headers:{cookie},payload:{action:'edit',version:report.version,assessment:{priority:'critical',location:null,people:null,injuries:null,resources:['boat'],reason:'Operator checked original report'}}});
    expect(edit.statusCode).toBe(200);
    const stale=await app.inject({method:'POST',url:'/api/reports/'+report.id+'/actions',headers:{cookie},payload:{action:'confirm',version:report.version}});
    expect(stale.statusCode).toBe(409);
    const confirmed=await app.inject({method:'POST',url:'/api/reports/'+report.id+'/actions',headers:{cookie},payload:{action:'confirm',version:edit.json().report.version}});
    expect(confirmed.json().report.verifiedLocation).toBeNull();
  });
  it('never serves media owned by another session',async()=>{
    const cookie=await session();
    const report=(await app.inject({method:'POST',url:'/api/reports',headers:{cookie},payload:{message:'Video forthcoming'}})).json().report;
    const response=await app.inject({url:'/api/reports/'+report.id+'/media',headers:{cookie:await session(),range:'bytes=0-100'}});
    expect(response.statusCode).toBe(404);
  });
});
