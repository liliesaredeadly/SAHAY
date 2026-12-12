import {assessmentRecord} from '../domains/intelligence/assessment';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {AIProvider,ProviderImage} from '../packages/core/src/types';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {processAttachment} from '../domains/media/processing';
import {runIntelligence,duplicateCandidates} from '../domains/intelligence/pipeline';
import {translateReport, TRANSLATION_VERSION} from '../domains/intelligence/translate';
import {createTranscriber} from '../domains/media/transcribe';
import {incidentSelection, mapIncident} from '../domains/review/incident-mapper';
import {maskPii} from '../packages/core/src/pipeline';
import {logAiFailure,logEvent} from '../lib/operations/log';
import {isRetryableWorkError as transient} from '../lib/operations/retryable';
import {effectiveAiLimit} from '../domains/intelligence/budget';

export interface ClaimedJob {id:string;report_id:string;attempts:number;retry_count?:number;worker_id:string;report:Record<string,any>;media:Record<string,any>[];}
export interface ProcessJobOptions {beforeAiCall?:(signal:AbortSignal)=>Promise<void>;signal?:AbortSignal;}
class ClaimFenced extends Error {}
class TransientWorkError extends Error {readonly retryable=true;}
class BudgetReached extends Error {}
const MAX_BYTES=25*1024*1024;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function mediaPath(job:ClaimedJob,asset:Record<string,any>,ready:boolean):string{
 const actor=ready?job.report.created_by:asset.created_by??job.report.created_by;
 if(!UUID.test(String(actor))||!UUID.test(job.report_id)||!UUID.test(String(asset.id))||asset.report_id&&asset.report_id!==job.report_id)throw Error('Invalid attachment ownership.');
 const path=ready?asset.processed_path:asset.storage_path;
 const prefix=`${actor}/${job.report_id}/${asset.id}/`;
 if(typeof path!=='string'||!path.startsWith(prefix)||!/^[-a-zA-Z0-9.]+$/.test(path.slice(prefix.length))||path.includes('..'))throw Error('Invalid attachment ownership.');
 return path;
}

export async function processJob(db:SupabaseClient,job:ClaimedJob,provider:AIProvider,options:ProcessJobOptions={}){
 let fenced=false;
 const controller=new AbortController();
 const fence=()=>{fenced=true;controller.abort();};
 options.signal?.addEventListener('abort',fence,{once:true});
 if(options.signal?.aborted)fence();
 let checking:Promise<boolean>|undefined;
 const guard=async():Promise<boolean>=>{
  if(fenced)return false;
  if(checking)return await checking;
  checking=(async()=>{try{const {data,error}=await db.rpc('heartbeat_processing_job',{p_job_id:job.id,p_attempt:job.attempts,p_worker_id:job.worker_id});if(error||data!==true)fence();}catch{fence();}return !fenced;})().finally(()=>{checking=undefined;});
  return await checking;
 };
 const requireClaim=async()=>{if(!await guard())throw new ClaimFenced();};
 let heartbeat:ReturnType<typeof setInterval>|undefined;
 let directory:string|undefined;
 const images:ProviderImage[]=[];
 const transcripts:string[]=[];
 const mediaFlags=new Set<string>();
 const acceptedMedia:Record<string,any>[]=[];
 let mediaDuration:number|null=null,budgetReached=false;
 const reserve=async()=>{
  await requireClaim();
  if(budgetReached)throw new BudgetReached();
   const limit=effectiveAiLimit();
   if(limit===null){budgetReached=true;mediaFlags.add('ai_budget_unconfigured');throw new BudgetReached();}
  await options.beforeAiCall?.(controller.signal);
  await requireClaim();
   const {error}=await db.rpc('reserve_ai_call',{p_limit:limit});
  if(error){if(String(error.message).includes('AI_BUDGET_LIMIT')){budgetReached=true;mediaFlags.add('ai_budget_reached');throw new BudgetReached();}throw new TransientWorkError('AI budget service unavailable.');}
  await requireClaim();
 };
 const retry=async()=>{
  if(!await guard())return;
  const {error}=await db.rpc('retry_processing_job',{p_job_id:job.id,p_attempt:job.attempts,
   p_error:'A temporary processing service failure occurred. Ready attachments remain available for manual review.',
   p_delay_seconds:Math.min(60,2**Math.min(job.retry_count??1,5))});
  if(error)throw new TransientWorkError('Could not persist retry. Lease recovery will resume the job.');
 };
 try{
  if(!await guard())return;
  heartbeat=setInterval(()=>{void guard();},30_000);heartbeat.unref();
  directory=await mkdtemp(join(tmpdir(),'sahay-worker-'));
  for(const asset of (job.media??[]).slice(0,4)){
   await requireClaim();
   if(asset.status==='rejected')continue;
   const wasReady=asset.status==='ready'&&typeof asset.processed_path==='string';
   if(wasReady&&!provider.configured){acceptedMedia.push(asset);continue;}
   let uploadedPath:string|undefined;
   let committed=wasReady;
   let savedPath=wasReady?asset.processed_path as string:undefined;
   let savedMime=asset.mime as string,savedBytes=Number(asset.bytes),savedDuration=asset.duration_seconds??null;
   let transcript=typeof asset.transcript==='string'&&asset.transcript.trim()?maskPii(asset.transcript):null;
   try{
    const sourcePath=mediaPath(job,asset,wasReady);
    const {data,error}=await db.storage.from(wasReady?'incident-media-processed':'incident-media-raw').download(sourcePath,{}, {signal:controller.signal});
    if(error||!data)throw new TransientWorkError('Attachment download unavailable.');
    await requireClaim();
    if(!Number.isSafeInteger(data.size)||data.size<=0||data.size>MAX_BYTES)throw Error('Invalid attachment size.');
    const bytes=Buffer.from(await data.arrayBuffer());
    if(bytes.length!==data.size||bytes.length>MAX_BYTES)throw Error('Invalid attachment size.');
    const input=join(directory,randomUUID()+'.input');await writeFile(input,bytes,{mode:0o600});
    const media=await processAttachment(input,asset.kind,directory,{alreadyProcessed:wasReady,maxFrames:provider.configured?12-images.length:0,extractAudio:provider.configured&&!transcript});
    await requireClaim();
    if(!wasReady){
     if(!UUID.test(String(job.report.created_by)))throw Error('Invalid attachment ownership.');
     const extension=media.mime==='video/mp4'?'mp4':media.mime==='image/jpeg'?'jpg':'wav';
     uploadedPath=`${job.report.created_by}/${job.report_id}/${asset.id}/${randomUUID()}.${extension}`;
     const {error:uploadError}=await db.storage.from('incident-media-processed').upload(uploadedPath,await readFile(media.path),{contentType:media.mime,upsert:false,cacheControl:'0'});
     if(uploadError)throw new TransientWorkError('Processed storage unavailable.');
     await requireClaim();
     const {data:applied,error:applyError}=await db.rpc('update_processed_media',{p_job_id:job.id,p_attempt:job.attempts,p_media_id:asset.id,p_processed_path:uploadedPath,p_mime:media.mime,p_bytes:media.bytes,p_duration_seconds:media.durationSeconds,p_transcript:transcript,p_error:null});
     if(applyError){
       // A CHECK rejection is deterministic and the transaction cannot have adopted this object.
       if(applyError.code==='23514')throw Error('Processed attachment violates its storage contract.');
      // A lost RPC response can hide a committed write. Preserve that object.
      const {data:row,error:readError}=await db.from('media_assets').select('processed_path,status').eq('id',asset.id).maybeSingle();
      if(!readError&&row?.processed_path===uploadedPath){committed=true;savedPath=uploadedPath;}
      else if(readError){committed=true;mediaFlags.add('media_save_requires_review');}
      throw new TransientWorkError('Media state temporarily unavailable.');
     }
     if(applied!==true){fence();throw new ClaimFenced();}
     committed=true;savedPath=uploadedPath;savedMime=media.mime;savedBytes=media.bytes;savedDuration=media.durationSeconds;
    }
    images.push(...media.frames.slice(0,Math.max(0,12-images.length)).map(frame=>({...frame,mediaId:asset.id})));
    if(media.durationSeconds!==null)mediaDuration=Math.max(mediaDuration??0,media.durationSeconds);
    if(media.audioPath&&!transcript){
     const asrKey=provider.name==='meta'?process.env.MODEL_API_KEY?.trim():undefined;
     if(!provider.configured||!asrKey){mediaFlags.add(provider.name==='llama'?'transcription_unsupported_provider':'audio_not_transcribed');}
     else{
      try{
       await reserve();
       const asr=await createTranscriber({provider:'meta',apiKey:asrKey,timeoutMs:45_000}).transcribe({audio:await readFile(media.audioPath),filename:'incident.wav',signal:controller.signal});
       for(const flag of asr.flags)mediaFlags.add(flag);
       if(asr.status==='failed'&&asr.flags.some(flag=>/transcription_(?:timeout|failed|upstream_error)/.test(flag)))throw new TransientWorkError('Transcription temporarily unavailable.');
       transcript=asr.status==='ready'&&asr.transcript?maskPii(asr.transcript):null;
       if(transcript){
        await requireClaim();
        const {data:applied,error}=await db.rpc('update_processed_media',{p_job_id:job.id,p_attempt:job.attempts,p_media_id:asset.id,p_processed_path:savedPath,p_mime:savedMime,p_bytes:savedBytes,p_duration_seconds:savedDuration,p_transcript:transcript,p_error:null});
        if(error)throw new TransientWorkError('Transcript state temporarily unavailable.');
        if(applied!==true){fence();throw new ClaimFenced();}
       }
      }catch(error){if(error instanceof BudgetReached){mediaFlags.add('audio_not_transcribed');}else if(error instanceof ClaimFenced||transient(error))throw error;else throw new TransientWorkError('Transcription temporarily unavailable.');}
     }
    }else if(!provider.configured&&(asset.kind==='audio'||media.hasAudio))mediaFlags.add('audio_not_transcribed');
    if(transcript){if(transcripts.join('\n').length+transcript.length<=40_000)transcripts.push(transcript);else mediaFlags.add('transcript_input_limit');}
    acceptedMedia.push({...asset,status:'ready',processed_path:savedPath,mime:savedMime,bytes:savedBytes,duration_seconds:savedDuration,transcript});
   }catch(error){
    if(error instanceof ClaimFenced||fenced)return;
    if(transient(error))throw error;
    mediaFlags.add('media_requires_review');
    if(!wasReady){
     await requireClaim();
     const {data:applied,error:saveError}=await db.rpc('update_processed_media',{p_job_id:job.id,p_attempt:job.attempts,p_media_id:asset.id,p_processed_path:null,p_mime:asset.mime,p_bytes:asset.bytes,p_duration_seconds:null,p_transcript:null,p_error:'This attachment could not be processed. Human review is required.'});
     if(saveError)throw new TransientWorkError('Media state temporarily unavailable.');
     if(applied!==true){fence();return;}
    }else acceptedMedia.push(asset);
   }finally{
    if(uploadedPath&&!committed){
     let cleanupFailed=false;
     try{const {error}=await db.storage.from('incident-media-processed').remove([uploadedPath]);cleanupFailed=Boolean(error);}
     catch{cleanupFailed=true;}
     if(cleanupFailed){
      // Observe a possible orphan; durable reconciliation is still required.
      mediaFlags.add('processed_media_cleanup_requires_review');
      try{logEvent('processed_media_cleanup_failed',{jobId:job.id,generation:job.attempts},'error');}
      catch{/* A logging outage must not change the original processing outcome. */}
     }
    }
   }
  }
  await requireClaim();
  let providerFailure:unknown;
  let aiStage:'extraction'|'translation'='extraction';
  const meteredProvider:AIProvider={...provider,generate:async(input)=>{try{await reserve();return await provider.generate({...input,signal:controller.signal});}catch(error){providerFailure=error;logAiFailure(error,{jobId:job.id,generation:job.attempts,stage:aiStage,hasImages:Boolean(input.images?.length)});throw error;}}};
  const output=await runIntelligence({text:job.report.original_text??'',reportedLocation:job.report.reported_location??null,images,transcript:transcripts.join('\n')||null,mediaDurationSeconds:mediaDuration},meteredProvider);
  if(fenced)return;
  if(transient(providerFailure)){await retry();return;}
  const transcriptSource=(item:typeof output.evidence[number])=>{
   if(item.source!=='transcript')return item;
   const sources=acceptedMedia.filter(asset=>typeof asset.transcript==='string'&&asset.transcript.includes(item.quote));
   const {mediaId:_ignored,...evidence}=item;
   if(sources.length===1)return {...evidence,mediaId:sources[0].id as string};
   mediaFlags.add('ambiguous_transcript_source');return evidence;
  };
  output.evidence=output.evidence.map(transcriptSource);
  output.needs=output.needs.map(need=>({...need,evidence:need.evidence.map(transcriptSource)}));
  output.flags=[...new Set([...output.flags,...mediaFlags])];
  if(output.reportedLocation&&provider.configured){
   const received=Date.parse(String(job.report.created_at));
   if(Number.isFinite(received)){
    const candidates:Record<string,any>[]=[],pageSize=100,maximum=500;
    let unavailable=false;
    for(let offset=0;offset<maximum;offset+=pageSize){
     await requireClaim();
     const {data,error}=await db.from('incidents').select(incidentSelection).eq('status','active')
      .gte('created_at',new Date(received-30*60*1000).toISOString()).lte('created_at',new Date(received+30*60*1000).toISOString())
      .order('created_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+pageSize-1);
     if(error){unavailable=true;break;}
     candidates.push(...(data??[]));
     if((data?.length??0)<pageSize)break;
     if(offset+pageSize===maximum)mediaFlags.add('duplicate_search_limited');
    }
    if(!unavailable){const current=mapIncident({id:job.report.incident_id,created_at:job.report.created_at,status:'active',verification_status:'needs_verification',original_reports:[{...job.report,media_assets:acceptedMedia}],...assessmentRecord(output)});output.duplicateCandidateIds=duplicateCandidates(current,candidates.map(mapIncident));}
    else output.flags=[...new Set([...output.flags,'duplicate_check_unavailable'])];
   }else output.flags=[...new Set([...output.flags,'duplicate_check_unavailable'])];
  }
  await requireClaim();
  const readingTranscripts = acceptedMedia.flatMap(asset => typeof asset.transcript === 'string' ? [asset.transcript] : []);
  aiStage='translation';
  const translations = await translateReport(job.report.original_text ?? '', readingTranscripts, {
   region: job.report.language_region ?? output.readingRegion, regionalLanguage: job.report.regional_language,
  }, job.report.reported_location ?? output.reportedLocation, meteredProvider);
  await requireClaim();
  if ((job.report.original_text || readingTranscripts.length) && Object.values(translations.texts).some(text => text === null)) {
   mediaFlags.add('translation_requires_review');
  }
  output.flags = [...new Set([...output.flags, ...mediaFlags])];
  const {error:finishError}=await db.rpc('finish_processing_job',{p_job_id:job.id,p_attempt:job.attempts,p_result:{...assessmentRecord(output),translations,translation_version:TRANSLATION_VERSION},p_error:null});
  if(finishError)throw new TransientWorkError('Analysis state temporarily unavailable.');
 }catch(error){
  if(!fenced){
   if(transient(error))await retry();
   else if(await guard()){
    const saved=await db.rpc('finish_processing_job',{p_job_id:job.id,p_attempt:job.attempts,p_result:null,p_error:'Processing could not complete. Manual review remains available; retry when the worker is available.'});
    if(saved.error)throw new TransientWorkError('Could not persist failure. Lease recovery will resume the job.');
   }
  }
 }finally{
  if(heartbeat)clearInterval(heartbeat);
  options.signal?.removeEventListener('abort',fence);
  if(directory)await rm(directory,{recursive:true,force:true}).catch(()=>{});
 }
}
