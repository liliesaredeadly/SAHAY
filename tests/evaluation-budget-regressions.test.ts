import {afterEach,expect,it,vi} from 'vitest';
import {execFile} from 'node:child_process';import {promisify} from 'node:util';
import type {LabelledFixture} from '../domains/intelligence/evaluation';
import {processJob} from '../services/process-job';
vi.mock('dotenv',()=>({default:{config:()=>{}}}));
vi.mock('../domains/intelligence/provider',()=>({configuredProvider:()=>({configured:false})}));
afterEach(()=>{process.exitCode=undefined;vi.unstubAllEnvs();});
const fixture:LabelledFixture={id:'00000000-0000-4000-8000-000000000001',text:'Help',location:null,expected:{location:null,people:null,injuries:null,disaster:null,needs:[],severity:null},duplicates:[]};
const data={languages:['en'],reportedLocation:null,affectedPeople:null,peopleText:null,injuries:null,confidence:null,evidence:[],needs:[],observations:[]};
it('defaults the advertised evaluator to no network even when provider keys exist',async()=>{
 const command="globalThis.fetch=async()=>{console.log('FORBIDDEN_NETWORK');throw Error('Network forbidden');}; process.argv=[process.execPath,'./scripts/evaluate.ts']; await import('./scripts/evaluate.ts');";
 const result=await promisify(execFile)(process.execPath,['--import','tsx','--input-type','module','-e',command],{cwd:process.cwd(),env:{...process.env,AI_PROVIDER:'meta',MODEL_API_KEY:'fixture-only',AI_MAX_CALLS:'25'},windowsHide:true}).catch(error=>({stdout:error.stdout as string,stderr:error.stderr as string,code:error.code}));
 expect(result.stdout).not.toContain('FORBIDDEN_NETWORK');expect(result).not.toHaveProperty('code');
 expect(result.stdout).toMatch(/offline|no model calls/i);
});
it('reserves each live evaluation attempt and stops before a rejected reservation can call the provider',async()=>{
 const module=await import('../scripts/evaluate') as Record<string,any>;
 expect(typeof module.evaluateFixtures).toBe('function');
 let reserved=0,calls=0,gated=0;
 const provider={name:'fixture',model:'fixture',configured:true,supportsVideo:false,generate:async()=>{calls++;return {data,model:'fixture',latencyMs:0};}};
 await expect(module.evaluateFixtures([fixture,fixture],provider,{reserve:async()=>{if(++reserved>1)throw Error('AI_BUDGET_LIMIT');},gate:async()=>{gated++;}})).rejects.toThrow('AI_BUDGET_LIMIT');
 expect(calls).toBe(1);expect(gated).toBe(1);
});
it.each([undefined,'','Infinity','1000','26','0','1.5','-1'])('disables paid work for absent/invalid approved budget %s',async value=>{
 vi.stubEnv('AI_MAX_CALLS',value);let calls=0;
 const provider={name:'fixture',model:'fixture',configured:true,supportsVideo:false,generate:async()=>{calls++;return {data,model:'fixture',latencyMs:0};}};
 const rpc=vi.fn(async(name:string)=>({data:name==='heartbeat_processing_job'?true:{applied:true},error:null}));
 await processJob({rpc} as never,{id:crypto.randomUUID(),report_id:crypto.randomUUID(),attempts:1,worker_id:'fixture',report:{original_text:'Help'},media:[]},provider);
 expect(calls).toBe(0);expect(rpc.mock.calls.some(([name])=>name==='reserve_ai_call')).toBe(false);
});
