import { randomUUID } from 'node:crypto';
import { openDatabase, type Database } from './db';
import { AppError } from './errors';
import type { AuditEvent, IntakeInput, MediaRecord, PipelineResult, Report, ReportPage, ReviewAction } from '../../../packages/core/src/types';

const ranks:Record<Report['priority'],number>={critical:0,high:1,medium:2,low:3,unassessed:4};
const allowed=['critical','high','medium','low'];
const now=()=>new Date().toISOString();
const parse=(row:Record<string,any>):Report=>JSON.parse(row.payload);
export interface Job {id:string; reportId:string; sessionId:string; attempts:number; retryCount:number}
export interface StoredMedia {rawKey:string|null; readyKey:string|null}
export interface ListOptions {filter?:string;search?:string;cursor?:string;limit?:number}
export class Store {
  constructor(public db:Database){}
  get kind(){return this.db.kind;}
  async close(){await this.db.close();}
  async ensureSession(id:string):Promise<boolean>{
    const rows=await this.db.q('SELECT expires_at FROM sessions WHERE id=$1',[id]);
    if(rows.length)return String(rows[0].expires_at)>now();
    await this.db.q('INSERT INTO sessions(id,expires_at) VALUES($1,$2) ON CONFLICT(id) DO NOTHING',[id,new Date(Date.now()+86400000).toISOString()]);return true;
  }
  async sessionValid(id:string){const rows=await this.db.q('SELECT id FROM sessions WHERE id=$1 AND expires_at>$2',[id,now()]);return !!rows.length;}
  async event(sessionId:string,reportId:string,kind:string){await this.db.q('INSERT INTO events(session_id,report_id,kind,created_at) VALUES($1,$2,$3,$4)',[sessionId,reportId,kind,now()]);}
  async addAudit(sessionId:string,reportId:string,action:string,detail:Record<string,unknown>){
    const item:AuditEvent={id:randomUUID(),reportId,action,at:now(),detail};
    await this.db.q('INSERT INTO audit(id,report_id,session_id,created_at,payload) VALUES($1,$2,$3,$4,$5)',[item.id,reportId,sessionId,item.at,JSON.stringify(item)]);
  }
  async getReport(sessionId:string,id:string):Promise<Report|null>{
    const rows=await this.db.q('SELECT payload FROM reports WHERE session_id=$1 AND id=$2',[sessionId,id]);return rows[0]?parse(rows[0]):null;
  }
  async rawMedia(sessionId:string,id:string):Promise<StoredMedia|null>{
    const rows=await this.db.q('SELECT raw_key,ready_key FROM reports WHERE session_id=$1 AND id=$2',[sessionId,id]);return rows[0]?{rawKey:rows[0].raw_key,readyKey:rows[0].ready_key}:null;
  }
  async byIdempotency(sessionId:string,key?:string){if(!key)return null;const rows=await this.db.q('SELECT payload FROM reports WHERE session_id=$1 AND idempotency_key=$2',[sessionId,key]);return rows[0]?parse(rows[0]):null;}
  async createReport(sessionId:string,input:IntakeInput,media:MediaRecord|null=null,rawKey:string|null=null):Promise<Report>{
    return this.db.tx(async()=>{
      // Serializes admissions per session across PostgreSQL API replicas.
      await this.db.q(this.kind==='postgres'?'SELECT id FROM sessions WHERE id=$1 FOR UPDATE':'SELECT id FROM sessions WHERE id=$1',[sessionId]);
      const existing=await this.byIdempotency(sessionId,input.idempotencyKey);if(existing)return existing;
      const backlog=await this.db.q("SELECT COUNT(*) AS count FROM jobs WHERE state IN ('pending','processing')");
      if(Number(backlog[0].count)>=2000)throw new AppError('QUEUE_FULL','The intake queue is full. Please retry shortly.',503);
      const count=await this.db.q('SELECT COUNT(*) AS count FROM reports WHERE session_id=$1',[sessionId]);
      if(Number(count[0].count)>=1000)throw new AppError('SESSION_LIMIT','This demo session has reached its report limit.',429);
      const timestamp=now(),id=randomUUID();
      const report:Report={id,createdAt:timestamp,updatedAt:timestamp,version:1,message:input.message,reportedLocation:input.reportedLocation||null,sourceType:media?'video':'text',priority:'unassessed',reason:'Awaiting assessment. Unknown facts remain unknown.',confidence:null,processingStatus:'queued',processingError:null,verificationStatus:'needs_verification',flags:['awaiting_assessment',...(!input.reportedLocation?['missing_location']:[])],extraction:null,assessment:null,suggestions:[],trace:[],model:null,saved:false,note:null,rejectionReason:null,media:media?{...media,url:null}:null,verifiedLocation:null,duplicateCandidateIds:[],groupId:null};
      await this.db.q('INSERT INTO reports(id,session_id,created_at,updated_at,version,priority_rank,review_status,processing_status,saved,search_text,payload,raw_key,ready_key,idempotency_key) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',[id,sessionId,timestamp,timestamp,1,4,report.verificationStatus,'queued',0,this.searchText(report),JSON.stringify(report),rawKey,null,input.idempotencyKey||null]);
      await this.db.q("INSERT INTO jobs(id,report_id,session_id,state,attempts,available_at,lease_until) VALUES($1,$2,$3,'pending',0,0,0)",[randomUUID(),id,sessionId]);
      await this.addAudit(sessionId,id,'received',{sourceType:report.sourceType});await this.event(sessionId,id,'created');return report;
    });
  }
  private searchText(report:Report){return [report.message,report.reportedLocation,report.assessment?.location,report.extraction?.location,report.assessment?.resources?.join(' '),report.extraction?.resources?.join(' ')].filter(Boolean).join(' ').toLowerCase();}
  private async persist(sessionId:string,report:Report){
    report.version++;report.updatedAt=now();
    await this.db.q('UPDATE reports SET payload=$1,version=$2,updated_at=$3,priority_rank=$4,review_status=$5,processing_status=$6,saved=$7,search_text=$8 WHERE session_id=$9 AND id=$10',[JSON.stringify(report),report.version,report.updatedAt,ranks[report.priority],report.verificationStatus,report.processingStatus,Number(report.saved),this.searchText(report),sessionId,report.id]);
    await this.event(sessionId,report.id,'updated');
  }
  private async lockedReport(sessionId:string,id:string){
    const rows=await this.db.q('SELECT payload FROM reports WHERE session_id=$1 AND id=$2'+(this.kind==='postgres'?' FOR UPDATE':''),[sessionId,id]);
    if(!rows[0])throw new AppError('NOT_FOUND','Report not found.',404);return parse(rows[0]);
  }
  private async currentJob(job:Job,lock=false):Promise<boolean>{
    const rows=await this.db.q("SELECT id FROM jobs WHERE id=$1 AND report_id=$2 AND session_id=$3 AND state='processing' AND attempts=$4 AND lease_until>$5"+(lock&&this.kind==='postgres'?' FOR UPDATE':''),[job.id,job.reportId,job.sessionId,job.attempts,Date.now()]);
    return rows.length>0;
  }
  async isJobCurrent(job:Job):Promise<boolean>{return this.currentJob(job);}
  private async ownsReportJob(sessionId:string,id:string,job?:Job):Promise<boolean>{
    return !job||(job.sessionId===sessionId&&job.reportId===id&&await this.currentJob(job,true));
  }
  async review(sessionId:string,id:string,action:ReviewAction):Promise<Report>{
    return this.db.tx(async()=>{
      const report=await this.lockedReport(sessionId,id);
      if(action.version!==report.version)throw new AppError('VERSION_CONFLICT','This report changed. Reload the latest version before reviewing.',409);
      if(report.verificationStatus==='rejected'&&!['undo','save','note'].includes(action.action))throw new AppError('REPORT_REJECTED','Restore this report before reviewing.');
      switch(action.action){
        case 'confirm':
          if(!allowed.includes(report.priority)||(!report.assessment&&!report.extraction))throw new AppError('ASSESSMENT_REQUIRED','Record a priority and assessment before confirming.');
          if(!report.assessment)report.assessment={priority:report.priority,reason:report.reason,location:report.extraction?.location??report.reportedLocation,people:report.extraction?.people??null,injuries:report.extraction?.injuries??null,resources:report.extraction?.resources??null};
          report.verificationStatus='operator_reviewed';break;
        case 'edit':
          if(!action.assessment||!allowed.includes(action.assessment.priority)||!action.assessment.reason.trim())throw new AppError('ASSESSMENT_REQUIRED','Select a priority and give an evidence-based reason.');
          report.assessment=action.assessment;report.priority=action.assessment.priority;report.reason=action.assessment.reason;report.verificationStatus='needs_verification';report.suggestions=[];
          if(action.assessment.location!==report.verifiedLocation?.label)report.verifiedLocation=null;break;
        case 'reject':
          if(!action.reason?.trim())throw new AppError('REASON_REQUIRED','A rejection reason is required.');
          report.verificationStatus='rejected';report.rejectionReason=action.reason;break;
        case 'undo':report.verificationStatus='needs_verification';report.rejectionReason=null;break;
        case 'save':report.saved=Boolean(action.saved);break;
        case 'note':report.note=action.note?.trim()||null;break;
        case 'verify_location':
          if(!action.location||!Number.isFinite(action.location.lat)||!Number.isFinite(action.location.lng)||Math.abs(action.location.lat)>90||Math.abs(action.location.lng)>180)throw new AppError('INVALID_LOCATION','Supply an explicitly reviewed location and valid coordinates.');
          report.verifiedLocation={...action.location,verifiedAt:now()};break;
        default:throw new AppError('INVALID_ACTION','Unknown review action.');
      }
      await this.persist(sessionId,report);await this.addAudit(sessionId,id,action.action,{...action,version:report.version});return report;
    });
  }
  async applyPipeline(sessionId:string,id:string,result:PipelineResult,job?:Job):Promise<boolean>{
    return this.db.tx(async()=>{
      const report=await this.lockedReport(sessionId,id);
      if(!await this.ownsReportJob(sessionId,id,job))return false;
      report.extraction=result.extraction;report.confidence=result.confidence;report.flags=result.flags;report.trace=result.trace;report.model=result.model;report.processingStatus='ready';report.processingError=null;
      report.priority=report.assessment?.priority??result.priority;report.reason=report.assessment?.reason??result.reason;
      if(!report.assessment)report.suggestions=result.suggestions;
      await this.persist(sessionId,report);await this.addAudit(sessionId,id,'analyzed',{model:result.model,flags:result.flags,usage:result.usage??null});
      return true;
    });
  }
  async markProcessing(sessionId:string,id:string,job?:Job):Promise<boolean>{return this.db.tx(async()=>{const report=await this.lockedReport(sessionId,id);if(!await this.ownsReportJob(sessionId,id,job))return false;report.processingStatus='processing';report.processingError=null;await this.persist(sessionId,report);return true;});}
  async failReport(sessionId:string,id:string,message:string,job?:Job):Promise<boolean>{return this.db.tx(async()=>{const report=await this.lockedReport(sessionId,id);if(!await this.ownsReportJob(sessionId,id,job))return false;report.processingStatus='failed';report.processingError=message;report.flags=[...new Set([...report.flags.filter(flag=>flag!=='awaiting_assessment'),'ai_unavailable','needs_human_verification'])];await this.persist(sessionId,report);await this.addAudit(sessionId,id,'analysis_failed',{message});return true;});}
  async updateMedia(sessionId:string,id:string,media:MediaRecord,readyKey?:string,job?:Job):Promise<boolean>{
    return this.db.tx(async()=>{const report=await this.lockedReport(sessionId,id);if(!await this.ownsReportJob(sessionId,id,job))return false;report.media=media;await this.persist(sessionId,report);if(readyKey)await this.db.q('UPDATE reports SET ready_key=$1 WHERE session_id=$2 AND id=$3',[readyKey,sessionId,id]);return true;});
  }
  async setDuplicateCandidates(sessionId:string,id:string,candidates:string[],job?:Job):Promise<boolean>{return this.db.tx(async()=>{const report=await this.lockedReport(sessionId,id);if(!await this.ownsReportJob(sessionId,id,job))return false;report.duplicateCandidateIds=candidates;await this.persist(sessionId,report);return true;});}
  async claimJob(nowMs=Date.now(),leaseMs=120000,id?:string):Promise<Job|null>{
    return this.db.tx(async()=>{
      const parameters:unknown[]=[nowMs,nowMs];let condition="((state='pending' AND available_at<=$1) OR (state='processing' AND lease_until<$2))";
      if(id){condition+=' AND id=$3';parameters.push(id);}
      const rows=await this.db.q('SELECT * FROM jobs WHERE '+condition+' ORDER BY available_at,id LIMIT 1'+(this.kind==='postgres'?' FOR UPDATE SKIP LOCKED':''),parameters);
      const row=rows[0];if(!row)return null;
      await this.db.q("UPDATE jobs SET state='processing',attempts=attempts+1,retry_count=retry_count+1,lease_until=$1 WHERE id=$2",[nowMs+leaseMs,row.id]);
      return {id:row.id,reportId:row.report_id,sessionId:row.session_id,attempts:Number(row.attempts)+1,retryCount:Number(row.retry_count)+1};
    });
  }
  async pendingJobs(limit=30){return this.db.q("SELECT id,attempts FROM jobs WHERE (state='pending' AND available_at<=$1) OR (state='processing' AND lease_until<$1) ORDER BY available_at LIMIT "+Math.min(100,limit),[Date.now()]);}
  async heartbeatJob(id:string,attempt:number):Promise<boolean>{const time=Date.now();const rows=await this.db.q("UPDATE jobs SET lease_until=$1 WHERE id=$2 AND attempts=$3 AND state='processing' AND lease_until>$4 RETURNING id",[time+120000,id,attempt,time]);return rows.length>0;}
  async reserveAiCall(limit:number,job:Job){
    return this.db.tx(async()=>{
      if(!await this.currentJob(job,true))throw new AppError('CLAIM_EXPIRED','The processing claim has expired.',409);
      if(!Number.isSafeInteger(limit)||limit<1||limit>25)throw new AppError('AI_BUDGET_LIMIT','Configure an explicit AI limit within the approved ceiling. Manual review remains available.',429);
      await this.db.q("INSERT INTO usage_counters(id,count) VALUES('ai_calls',0) ON CONFLICT(id) DO NOTHING");
      const rows=await this.db.q("SELECT count FROM usage_counters WHERE id='ai_calls'"+(this.kind==='postgres'?' FOR UPDATE':''));
      if(Number(rows[0].count)>=limit)throw new AppError('AI_BUDGET_LIMIT','The configured AI call limit has been reached. Manual review remains available.',429);
      await this.db.q("UPDATE usage_counters SET count=count+1 WHERE id='ai_calls'");return Number(rows[0].count)+1;
    });
  }
  async completeJob(id:string,attempt:number):Promise<boolean>{const rows=await this.db.q("UPDATE jobs SET state='done',lease_until=0 WHERE id=$1 AND attempts=$2 AND state='processing' AND lease_until>$3 RETURNING id",[id,attempt,Date.now()]);return rows.length>0;}
  async retryJob(id:string,delayMs:number,error:string,attempt:number):Promise<boolean>{const time=Date.now();const rows=await this.db.q("UPDATE jobs SET state='pending',available_at=$1,lease_until=0,last_error=$2 WHERE id=$3 AND attempts=$4 AND state='processing' AND lease_until>$5 RETURNING id",[time+delayMs,error,id,attempt,time]);return rows.length>0;}
  async deadJob(id:string,error:string,attempt:number):Promise<boolean>{const rows=await this.db.q("UPDATE jobs SET state='failed',lease_until=0,last_error=$1 WHERE id=$2 AND attempts=$3 AND state='processing' AND lease_until>$4 RETURNING id",[error,id,attempt,Date.now()]);return rows.length>0;}
  async retryReport(sessionId:string,id:string,version:number){
    return this.db.tx(async()=>{const report=await this.lockedReport(sessionId,id);if(report.version!==version)throw new AppError('VERSION_CONFLICT','Reload the changed report before retrying.',409);if(report.processingStatus==='processing'||report.processingStatus==='queued')return report;
      report.processingStatus='queued';report.processingError=null;await this.persist(sessionId,report);await this.db.q("UPDATE jobs SET state='pending',retry_count=0,available_at=0,lease_until=0 WHERE session_id=$1 AND report_id=$2",[sessionId,id]);return report;});
  }
  async listReports(sessionId:string,options:ListOptions={}):Promise<ReportPage>{
    const limit=Math.max(1,Math.min(100,options.limit||30)),values:unknown[]=[sessionId];let where='session_id=$1';
    const add=(sql:string,value?:unknown)=>{if(value!==undefined){values.push(value);where+=' AND '+sql.replace('?', '$'+values.length);}else where+=' AND '+sql;};
    const filter=options.filter||'all';
    if(filter==='reviewed')add("review_status IN ('operator_reviewed','rejected')");
    else add("review_status<>'rejected'");
    if(allowed.includes(filter)||filter==='unassessed')add('priority_rank=?',ranks[filter as Report['priority']]);
    else if(filter==='needs_verification')add("review_status='needs_verification'");
    else if(filter==='saved')add('saved=1');
    else if(filter==='video')add("raw_key IS NOT NULL");
    // Missing location is filtered using immutable source/extraction below.
    if(options.search)add('search_text LIKE ?', '%'+options.search.toLowerCase().slice(0,200)+'%');
    if(options.cursor){
      try{const cursor=JSON.parse(Buffer.from(options.cursor,'base64url').toString());if(!Number.isInteger(cursor.rank)||typeof cursor.at!=='string'||typeof cursor.id!=='string')throw Error();
        values.push(cursor.rank,cursor.at,cursor.id);const n=values.length;where+=' AND (priority_rank>$'+(n-2)+' OR (priority_rank=$'+(n-2)+' AND (created_at>$'+(n-1)+' OR (created_at=$'+(n-1)+' AND id>$'+n+'))))';
      }catch{throw new AppError('INVALID_CURSOR','The report cursor is invalid.');}
    }
    const rows=await this.db.q('SELECT payload FROM reports WHERE '+where+' ORDER BY priority_rank,created_at,id LIMIT '+(filter==='missing_location'?1000:limit+1),values);
    let reports=rows.map(parse);if(filter==='missing_location')reports=reports.filter(report=>!report.extraction?.location&&!report.reportedLocation);
    const hasMore=reports.length>limit;reports=reports.slice(0,limit);const last=reports.at(-1);
    const summary=await this.db.q('SELECT payload FROM reports WHERE session_id=$1',[sessionId]);
    const all=summary.map(parse).filter(report=>report.verificationStatus!=='rejected');
    const revision=await this.revision(sessionId);
    return {reports,nextCursor:hasMore&&last?Buffer.from(JSON.stringify({rank:ranks[last.priority],at:last.createdAt,id:last.id})).toString('base64url'):null,total:all.length,counts:{critical:all.filter(r=>r.priority==='critical').length,high:all.filter(r=>r.priority==='high').length,medium:all.filter(r=>r.priority==='medium').length,low:all.filter(r=>r.priority==='low').length,unassessed:all.filter(r=>r.priority==='unassessed').length,needsVerification:all.filter(r=>r.verificationStatus==='needs_verification').length,video:all.filter(r=>r.sourceType==='video').length},revision};
  }
  async revision(sessionId:string){const rows=await this.db.q('SELECT MAX(seq) AS revision FROM events WHERE session_id=$1',[sessionId]);return Number(rows[0]?.revision||0);}
  async audit(sessionId:string,id:string):Promise<AuditEvent[]>{if(!await this.getReport(sessionId,id))throw new AppError('NOT_FOUND','Report not found.',404);const rows=await this.db.q('SELECT payload FROM audit WHERE session_id=$1 AND report_id=$2 ORDER BY created_at,id',[sessionId,id]);return rows.map(row=>JSON.parse(row.payload));}
  async confirmGroup(sessionId:string,ids:string[]){
    if(ids.length<2||ids.length>10)throw new AppError('INVALID_GROUP','Select between two and ten reports.');
    return this.db.tx(async()=>{const reports:Report[]=[];for(const id of [...new Set(ids)].sort())reports.push(await this.lockedReport(sessionId,id));
      const locations=reports.map(report=>(report.extraction?.location??report.reportedLocation)?.trim());
      if(locations.some(value=>!value))throw new AppError('LOCATION_REQUIRED','Reports without location evidence cannot be merged.');
      if(new Set(locations.map(value=>value!.trim().toLowerCase())).size!==1)throw new AppError('LOCATION_CONFLICT','Resolve different location evidence before grouping.');
      const groupId=randomUUID();for(const report of reports){report.groupId=groupId;await this.persist(sessionId,report);await this.addAudit(sessionId,report.id,'group_confirmed',{groupId,ids});}return {groupId,reports};
    });
  }
  async expiredMedia(){return this.db.q('SELECT reports.raw_key,reports.ready_key FROM reports JOIN sessions ON sessions.id=reports.session_id WHERE sessions.expires_at<$1',[now()]);}
  async cleanupExpired(){await this.db.q('DELETE FROM sessions WHERE expires_at<$1',[now()]);}
}
export async function createStore(options:{dataDir:string;databaseUrl?:string}){return new Store(await openDatabase(options.dataDir,options.databaseUrl));}
