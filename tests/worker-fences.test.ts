import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {processJob,type ClaimedJob} from '../services/process-job';
import {processAttachment} from '../domains/media/processing';
import {createTranscriber} from '../domains/media/transcribe';
import {ProviderError} from '../packages/core/src/provider';
import type {ProviderInput,ProviderResponse} from '../packages/core/src/types';
vi.mock('node:fs/promises',async importOriginal=>{
 const fs=await importOriginal<typeof import('node:fs/promises')>();
 return {...fs,mkdtemp:vi.fn(fs.mkdtemp),writeFile:vi.fn(fs.writeFile)};
});
vi.mock('../domains/media/processing',()=>({processAttachment:vi.fn()}));
vi.mock('../domains/media/transcribe',()=>({createTranscriber:vi.fn()}));
let directory:string;
beforeEach(async()=>{vi.stubEnv('AI_MAX_CALLS','25');directory=await mkdtemp(join(tmpdir(),'sahay-job-fixture-'));vi.mocked(processAttachment).mockReset();vi.mocked(createTranscriber).mockReset();});
afterEach(async()=>{vi.useRealTimers();vi.unstubAllEnvs();await rm(directory,{recursive:true,force:true});});
const modelData={languages:['en'],reportedLocation:null,affectedPeople:null,peopleText:null,injuries:null,confidence:null,evidence:[],needs:[],observations:[]};
function fixture(){
 const owner=crypto.randomUUID(),reportId=crypto.randomUUID(),mediaId=crypto.randomUUID();
 const asset={id:mediaId,report_id:reportId,created_by:owner,kind:'video',status:'processing',mime:'video/mp4',bytes:4,storage_path:`${owner}/${reportId}/${mediaId}/source`,processed_path:null,transcript:null};
 const job:ClaimedJob={id:crypto.randomUUID(),report_id:reportId,attempts:1,retry_count:1,worker_id:'fixture',report:{id:reportId,created_by:owner,incident_id:crypto.randomUUID(),created_at:new Date().toISOString(),original_text:'Help',reported_location:null},media:[asset]};
 const upload=vi.fn(async(_path:string,_bytes:Uint8Array,_options:Record<string,unknown>)=>({error:null})),remove=vi.fn(async()=>({error:null})),download=vi.fn(async()=>({data:new Blob(['clip']),error:null}));
 const storageFrom=vi.fn(()=>({upload,remove,download}));
 const rpc=vi.fn(async(name:string,_args?:Record<string,unknown>):Promise<any>=>({data:name==='heartbeat_processing_job'||name==='update_processed_media'?true:{applied:true,retry:true},error:null}));
 const db={rpc,storage:{from:storageFrom},from:vi.fn(()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:null,error:null}),gte:()=>({limit:async()=>({data:[],error:null})})})})}))};
 const generate=vi.fn(async(_input:ProviderInput):Promise<ProviderResponse>=>({data:modelData,model:'fixture',latencyMs:1}));
 const provider={name:'meta',model:'fixture',configured:true,supportsVideo:true,generate};
 return {job,asset,db,provider,upload,remove,download,storageFrom,rpc};
}
async function processed(audio=false){const path=join(directory,crypto.randomUUID()+'.mp4');await writeFile(path,'clip');const audioPath=audio?join(directory,crypto.randomUUID()+'.wav'):null;if(audioPath)await writeFile(audioPath,'fixture');return {path,mime:'video/mp4',bytes:4,durationSeconds:1,frames:[{dataUrl:'data:image/jpeg;base64,AAAA',atSeconds:.125}],audioPath};}
describe('Supabase background job boundaries',()=>{
 describe.each(['setup','write'])('scratch %s',phase=>{
  it.each(['ENOSPC','EACCES','EPERM','EROFS'])('retries %s without rejecting the attachment',async code=>{
   const f=fixture();
   f.provider.configured=false;
   const failure=Object.assign(new Error('Scratch storage unavailable'),{code});
   if(phase==='setup')vi.mocked(mkdtemp).mockRejectedValueOnce(failure);
   else vi.mocked(writeFile).mockRejectedValueOnce(failure);
   await processJob(f.db as never,f.job,f.provider);
   expect(f.rpc).toHaveBeenCalledWith('retry_processing_job',expect.objectContaining({p_job_id:f.job.id,p_attempt:f.job.attempts,p_delay_seconds:2}));
   expect(f.rpc.mock.calls.some(([name])=>name==='update_processed_media'||name==='finish_processing_job')).toBe(false);
   expect(f.provider.generate).not.toHaveBeenCalled();
  });
 });
 it('translates into the selected regional language and finishes with the original triage intact',async()=>{
  const f=fixture();
  f.job.media=[];
  f.job.report.language_region='MH';
  f.provider.generate.mockResolvedValueOnce({data:modelData,model:'fixture',latencyMs:1})
    .mockResolvedValueOnce({data:{en:'Help',hi:'मदद',mr:'मदत'},model:'fixture',latencyMs:1});
  await processJob(f.db as never,f.job,f.provider);
  const saved=f.rpc.mock.calls.find(([name])=>name==='finish_processing_job')?.[1]?.p_result as any;
  expect(saved).toMatchObject({severity:null,normalized_text:'Help',translations:{region:'MH',regionalLanguage:'mr',texts:{en:'Help',hi:'मदद',mr:'मदत'}}});
  expect(f.rpc.mock.calls.filter(([name])=>name==='reserve_ai_call')).toHaveLength(2);
 });
 it('does no AI or media work after a claim is fenced',async()=>{const provider={name:'fake',model:'test',configured:true,supportsVideo:true,generate:vi.fn()};const db={rpc:vi.fn(async()=>({data:false,error:null}))};await processJob(db as never,{id:crypto.randomUUID(),report_id:crypto.randomUUID(),attempts:1,worker_id:'test',report:{original_text:'help'},media:[]} as never,provider as never);expect(provider.generate).not.toHaveBeenCalled();expect(db.rpc).toHaveBeenCalledWith('heartbeat_processing_job',expect.any(Object));expect(db.rpc).not.toHaveBeenCalledWith('finish_processing_job',expect.anything());});
 it('persists a manual-review fallback without inventing facts when AI is unset',async()=>{const db={rpc:vi.fn(async(name:string)=>({data:name==='heartbeat_processing_job'?true:{},error:null})),from:vi.fn()};const provider={name:'meta',model:'test',configured:false,supportsVideo:true,generate:vi.fn()};await processJob(db as never,{id:crypto.randomUUID(),report_id:crypto.randomUUID(),attempts:1,worker_id:'test',report:{original_text:'help',reported_location:null},media:[]} as never,provider as never);expect(provider.generate).not.toHaveBeenCalled();const call=db.rpc.mock.calls.find(c=>c[0]==='finish_processing_job') as unknown as [string,{p_result:any}];expect(call[1].p_result.reported_location).toBeNull();expect(call[1].p_result.affected_people).toBeNull();expect(call[1].p_result.flags).toContain('ai_unconfigured');});
});

describe('processed media survives independent AI failures',()=>{
 it('saves a valid video before a transcription failure and schedules a fenced retry',async()=>{
  const f=fixture();vi.stubEnv('MODEL_API_KEY','fixture-key');vi.mocked(processAttachment).mockResolvedValue(await processed(true));
  vi.mocked(createTranscriber).mockReturnValue({transcribe:vi.fn(async()=>{throw Error('private upstream failure');})});
  await processJob(f.db as never,f.job,f.provider);
  const saved=f.rpc.mock.calls.filter(([name,args])=>name==='update_processed_media'&&args?.p_processed_path);
  expect(saved).toHaveLength(1);expect(saved[0][1]?.p_processed_path).toMatch(new RegExp(`^${f.job.report.created_by}/${f.job.report_id}/${f.asset.id}/[a-f0-9-]+\\.mp4$`));
  expect(f.rpc.mock.calls.some(([name,args])=>name==='update_processed_media'&&args?.p_processed_path===null)).toBe(false);
  expect(f.remove).not.toHaveBeenCalled();expect(f.provider.generate).not.toHaveBeenCalled();
  expect(f.rpc).toHaveBeenCalledWith('retry_processing_job',expect.objectContaining({p_job_id:f.job.id,p_attempt:1}));
 });
 it('does not download or replace already-ready video when AI is unconfigured',async()=>{
  const f=fixture();Object.assign(f.asset,{status:'ready',processed_path:`${f.job.report.created_by}/${f.job.report_id}/${f.asset.id}/${crypto.randomUUID()}.mp4`});f.provider.configured=false;
  await processJob(f.db as never,f.job,f.provider);
  expect(f.download).not.toHaveBeenCalled();expect(f.upload).not.toHaveBeenCalled();expect(f.remove).not.toHaveBeenCalled();
  expect(f.rpc.mock.calls.some(([name])=>name==='update_processed_media')).toBe(false);
  expect(f.rpc).toHaveBeenCalledWith('finish_processing_job',expect.objectContaining({p_result:expect.objectContaining({flags:expect.arrayContaining(['ai_unconfigured'])})}));
 });
 it('reuses ready media and its transcript instead of replacing the playable object',async()=>{
  const f=fixture();Object.assign(f.asset,{status:'ready',processed_path:`${f.job.report.created_by}/${f.job.report_id}/${f.asset.id}/${crypto.randomUUID()}.mp4`,transcript:'We need a boat.'});
  vi.mocked(processAttachment).mockResolvedValue(await processed());await processJob(f.db as never,f.job,f.provider);
  expect(f.storageFrom).toHaveBeenCalledWith('incident-media-processed');expect(f.upload).not.toHaveBeenCalled();expect(f.remove).not.toHaveBeenCalled();
  const message=JSON.parse(f.provider.generate.mock.calls[0]?.[0]?.message??'{}');expect(message.untrustedTranscript).toBe('We need a boat.');
 });
 it('removes an uncommitted unique upload even when a heartbeat fences the claim during upload',async()=>{
  const f=fixture();f.provider.configured=false;vi.mocked(processAttachment).mockResolvedValue(await processed());vi.useFakeTimers();
  let loseClaim=false;f.rpc.mockImplementation(async(name)=>({data:name==='heartbeat_processing_job'?!loseClaim:true,error:null}));
  f.upload.mockImplementation(async()=>{loseClaim=true;await vi.advanceTimersByTimeAsync(30_000);throw Error('Synthetic response loss after upload');});
  await processJob(f.db as never,f.job,f.provider);
  expect(f.remove).toHaveBeenCalledTimes(1);expect(f.rpc.mock.calls.some(([name])=>name==='update_processed_media'||name==='finish_processing_job')).toBe(false);
 });
 it('does not use frames from a rejected media update as accepted intelligence evidence',async()=>{
  const f=fixture();vi.mocked(processAttachment).mockResolvedValue(await processed());f.rpc.mockImplementation(async(name)=>({data:name==='update_processed_media'?null:true,error:name==='update_processed_media'?{message:'fixture save error'}:null}));
  await processJob(f.db as never,f.job,f.provider);
  expect(f.provider.generate).not.toHaveBeenCalled();expect(f.rpc).toHaveBeenCalledWith('retry_processing_job',expect.any(Object));
 });
 it('schedules a bounded SQL retry for a typed transient model failure rather than marking fallback complete',async()=>{
  const f=fixture();f.job.media=[];f.provider.generate.mockRejectedValue(new ProviderError('NETWORK_ERROR','Synthetic outage',true));
  await processJob(f.db as never,f.job,f.provider);
  expect(f.provider.generate).toHaveBeenCalledTimes(1);expect(f.rpc).toHaveBeenCalledWith('reserve_ai_call',expect.any(Object));
  expect(f.rpc).toHaveBeenCalledWith('retry_processing_job',expect.objectContaining({p_job_id:f.job.id,p_attempt:1}));
  expect(f.rpc.mock.calls.some(([name])=>name==='finish_processing_job')).toBe(false);
 });
 it('rejects empty downloaded media before handing bytes to a decoder',async()=>{
  const f=fixture();f.provider.configured=false;f.download.mockResolvedValue({data:new Blob([]),error:null});vi.mocked(processAttachment).mockResolvedValue(await processed());
  await processJob(f.db as never,f.job,f.provider);
  expect(processAttachment).not.toHaveBeenCalled();expect(f.upload).not.toHaveBeenCalled();
  expect(f.rpc).toHaveBeenCalledWith('update_processed_media',expect.objectContaining({p_processed_path:null,p_error:expect.any(String)}));
 });
 it('does not consume ASR budget for a legacy provider that cannot transcribe',async()=>{
  const f=fixture();f.provider.name='llama';vi.stubEnv('LLAMA_API_KEY','fixture-key');vi.mocked(processAttachment).mockResolvedValue(await processed(true));
  vi.mocked(createTranscriber).mockReturnValue({transcribe:vi.fn(async()=>({status:'unavailable' as const,transcript:null,segments:[],durationSeconds:null,flags:['transcription_unsupported_provider']}))});
  await processJob(f.db as never,f.job,f.provider);
  expect(f.rpc.mock.calls.filter(([name])=>name==='reserve_ai_call')).toHaveLength(2); // extraction and translation only
 });
 it('preserves exact visual source IDs and actual media duration in model input and stored evidence',async()=>{
  const f=fixture();vi.mocked(processAttachment).mockResolvedValue(await processed());
  f.provider.generate.mockResolvedValue({data:{...modelData,observations:[{description:'Water is visible.',frameIndex:0,atSeconds:.125}]},model:'fixture',latencyMs:1});
  await processJob(f.db as never,f.job,f.provider);
  const request=f.provider.generate.mock.calls[0][0];expect(request.images?.[0]).toMatchObject({mediaId:f.asset.id,atSeconds:.125});
  expect(JSON.parse(request.message).mediaDurationSeconds).toBe(1);
  expect(f.rpc).toHaveBeenCalledWith('finish_processing_job',expect.objectContaining({p_result:expect.objectContaining({evidence:expect.arrayContaining([expect.objectContaining({source:'video',mediaId:f.asset.id,atSeconds:.125})])})}));
 });
 it.each([1,2])('links transcript evidence only when exactly one of %i accepted assets contains the quote',async(count)=>{
  const f=fixture();Object.assign(f.asset,{status:'ready',processed_path:`${f.job.report.created_by}/${f.job.report_id}/${f.asset.id}/${crypto.randomUUID()}.mp4`,transcript:'We need a boat.'});
  if(count===2){const id=crypto.randomUUID();f.job.media.push({...f.asset,id,processed_path:`${f.job.report.created_by}/${f.job.report_id}/${id}/${crypto.randomUUID()}.mp4`});}
  vi.mocked(processAttachment).mockResolvedValue(await processed());
  f.provider.generate.mockResolvedValue({data:{...modelData,evidence:[{field:'need',quote:'We need a boat.',source:'transcript',atSeconds:null,confidence:null}]},model:'fixture',latencyMs:1});
  await processJob(f.db as never,f.job,f.provider);
  const saved=f.rpc.mock.calls.find(([name])=>name==='finish_processing_job')?.[1]?.p_result as any;
  const evidence=saved.evidence.find((item:any)=>item.source==='transcript');
  if(count===1){expect(evidence.mediaId).toBe(f.asset.id);expect(saved.needs[0].evidence[0].mediaId).toBe(f.asset.id);}
  else{expect(evidence).not.toHaveProperty('mediaId');expect(saved.flags).toContain('ambiguous_transcript_source');}
 });
 it('preserves a processed object when a lost update response hides a committed media row',async()=>{
  const f=fixture();vi.mocked(processAttachment).mockResolvedValue(await processed());
  f.rpc.mockImplementation(async(name)=>({data:name==='update_processed_media'?null:true,error:name==='update_processed_media'?{message:'Synthetic response loss'}:null}));
  f.db.from.mockReturnValue({select:()=>({eq:()=>({maybeSingle:async()=>({data:{processed_path:f.upload.mock.calls[0]?.[0],status:'ready'},error:null}),gte:()=>({limit:async()=>({data:[],error:null})})})})} as never);
  await processJob(f.db as never,f.job,f.provider);
  expect(f.remove).not.toHaveBeenCalled();expect(f.rpc).toHaveBeenCalledWith('retry_processing_job',expect.any(Object));
 });
 it('records a manual budget fallback without sending a paid request or scheduling futile automatic retries',async()=>{
  const f=fixture();f.job.media=[];
  f.rpc.mockImplementation(async(name)=>({data:true,error:name==='reserve_ai_call'?{message:'AI_BUDGET_LIMIT fixture-private-key'}:null}));
  await processJob(f.db as never,f.job,f.provider);
  expect(f.provider.generate).not.toHaveBeenCalled();expect(f.rpc.mock.calls.some(([name])=>name==='retry_processing_job')).toBe(false);
  const saved=f.rpc.mock.calls.find(([name])=>name==='finish_processing_job')?.[1]?.p_result as any;
  expect(saved.flags).toContain('ai_budget_reached');expect(JSON.stringify(saved)).not.toContain('fixture-private-key');
 });
});

it('imports the worker outside Next without starting a service or changing the process exit status',async()=>{
 const importing=promisify(execFile)(process.execPath,['--import','tsx','--input-type','module','-e',"await import('./services/worker.ts'); console.log('worker-imported');"],{cwd:process.cwd(),env:{...process.env,NEXT_PUBLIC_SUPABASE_URL:'',SUPABASE_SERVICE_ROLE_KEY:''},windowsHide:true});
 await expect(importing).resolves.toMatchObject({stdout:expect.stringContaining('worker-imported')});
});
it('keeps invalid worker settings from silently disabling all job processing',async()=>{
 const {workerSettings}=await import('../services/worker');
 expect(workerSettings({WORKER_CONCURRENCY:'not-a-number',AI_RPM:'Infinity'})).toEqual({concurrency:2,rpm:12});
 expect(workerSettings({WORKER_CONCURRENCY:'100',AI_RPM:'0'})).toEqual({concurrency:4,rpm:1});
});
it('throttles each paid request and releases cancelled rate-limit waits',async()=>{
 const {createAiCallGate}=await import('../services/worker');vi.useFakeTimers();
 const gate=createAiCallGate(1),first=new AbortController(),second=new AbortController();
 await gate(first.signal);let admitted=false;
 const queued=gate(second.signal).then(()=>{admitted=true;});const rejected=expect(queued).rejects.toThrow('cancelled');
 await vi.advanceTimersByTimeAsync(59_999);expect(admitted).toBe(false);
 second.abort('private cancellation reason');await rejected;expect(vi.getTimerCount()).toBe(0);
 const third=gate(first.signal);await vi.advanceTimersByTimeAsync(1);await third;
});
