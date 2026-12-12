import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {mkdtemp,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import type {FastifyInstance} from 'fastify';
import {buildApp} from '../apps/api/src/app';

const fixture=vi.hoisted(()=>({text:'',missing:false}));
vi.mock('node:fs/promises',async importOriginal=>{
  const actual=await importOriginal<typeof import('node:fs/promises')>();
  return {...actual,readFile:async(...args:Parameters<typeof actual.readFile>)=>{
    if(String(args[0])===resolve('eval/results.json')) {
      if(fixture.missing)throw Object.assign(Error('Synthetic missing artifact'),{code:'ENOENT'});
      return fixture.text;
    }
    return actual.readFile(...args);
  }};
});

let app:FastifyInstance,directory:string;
beforeEach(async()=>{
  directory=await mkdtemp(join(tmpdir(),'sahay-trust-fixture-'));
  fixture.missing=false;
  app=await buildApp({dataDir:directory,databaseUrl:'',redisUrl:'',production:false,
    sessionSecret:'synthetic-trust-fixture-secret-with-more-than-32-characters',runWorker:false,
    provider:{name:'fixture',model:'fixture',configured:false,supportsVideo:false,generate:async()=>{throw Error('Offline fixture');}}});
});
afterEach(async()=>{await app?.close();await rm(directory,{recursive:true,force:true});});

it('adapts current evaluations to the reference client without inventing aggregate accuracy or safety checks',async()=>{
  fixture.text=JSON.stringify({status:'evaluated',executionMode:'live_metered',
    dataset:{name:'Synthetic development cases',version:'v3',samples:20,provenance:'Synthetic only',privateSource:'PRIVATE SOURCE'},
    model:'synthetic-model',metrics:{extractionAccuracy:.8,classificationAccuracy:.7,urgencyAccuracy:.6,verificationRate:1,
      duplicatePrecision:null,duplicateRecall:null,unsupportedClaimRate:.1},note:'Synthetic evaluation fixture',privateSource:'PRIVATE SOURCE'});
  const response=await app.inject({url:'/api/trust'});
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({dataset:'Synthetic development cases',samples:20,checks:[],
    modelEvaluation:{status:'completed',model:'synthetic-model',accuracy:null,hallucinationRate:null}});
  expect(response.body).not.toContain('PRIVATE SOURCE');
});

it('preserves validated historical reference measurements while stripping nested and root extras',async()=>{
  fixture.text=JSON.stringify({dataset:'Synthetic reference cases',samples:28,
    checks:[{name:'Grounding safeguards',passed:3,total:4,source:'PRIVATE SOURCE'}],
    modelEvaluation:{status:'completed',model:'historical-model',accuracy:.75,hallucinationRate:.1,source:'PRIVATE SOURCE'},source:'PRIVATE SOURCE'});
  const response=await app.inject({url:'/api/trust'});
  expect(response.json()).toEqual({dataset:'Synthetic reference cases',samples:28,
    checks:[{name:'Grounding safeguards',passed:3,total:4}],
    modelEvaluation:{status:'completed',model:'historical-model',accuracy:.75,hallucinationRate:.1}});
});

it.each(['{"status":"evaluated"}',JSON.stringify({dataset:'Untrusted counts',samples:28,
  checks:[{name:'Impossible check',passed:5,total:4}],modelEvaluation:{status:'not_run',model:null,accuracy:null,hallucinationRate:null}}),
  JSON.stringify({dataset:'Oversized artifact',samples:28,checks:[],
    modelEvaluation:{status:'not_run',model:null,accuracy:null,hallucinationRate:null},extra:'x'.repeat(1_000_001)})])('returns unknown measurements for an invalid artifact',async text=>{
  fixture.text=text;
  const response=await app.inject({url:'/api/trust'});
  expect(response.json()).toEqual({dataset:'No validated evaluation recorded',samples:0,checks:[],
    modelEvaluation:{status:'not_run',model:null,accuracy:null,hallucinationRate:null}});
});

it('does not fabricate a labelled sample count when the artifact is missing',async()=>{
  fixture.missing=true;
  const response=await app.inject({url:'/api/trust'});
  expect(response.json()).toMatchObject({samples:0,checks:[],modelEvaluation:{status:'not_run',accuracy:null,hallucinationRate:null}});
});
