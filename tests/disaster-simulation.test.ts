import {afterAll,expect,it,vi} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import sharp from 'sharp';
import {processJob,type ClaimedJob} from '../services/process-job';
import {ProviderError} from '../packages/core/src/provider';
import type {AIProvider,ProviderInput} from '../packages/core/src/types';

// This is an isolated, sequential SQL/policy/fault rehearsal. It does not measure hosted throughput or model accuracy.
const db=new PGlite();
const operators=Array.from({length:5},(_,i)=>`10000000-0000-4000-8000-${String(i+1).padStart(12,'0')}`);
const citizen='20000000-0000-4000-8000-000000000001',outsider='20000000-0000-4000-8000-000000000002',viewer='20000000-0000-4000-8000-000000000003';
afterAll(async()=>{vi.unstubAllEnvs();await db.close();});
async function identity(id:string,role='authenticated'){
 await db.exec('RESET ROLE');await db.query("SELECT set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role',$2,false)",[id,role]);await db.exec('SET ROLE '+role);
}
async function rpc(name:string,args:unknown[]=[]):Promise<any>{return (await db.query<{value:any}>(`SELECT public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) AS value`,args)).rows[0].value;}
async function namedRpc(name:string,args:Record<string,unknown>):Promise<any>{
 const keys=Object.keys(args);return (await db.query<{value:any}>(`SELECT public.${name}(${keys.map((key,i)=>key+'=>$'+(i+1)).join(',')}) AS value`,Object.values(args))).rows[0].value;
}
const cases=[
 {language:'hi',text:'वार्ड ४ स्कूल में ३ लोग फँसे हैं, पानी बढ़ रहा है।'},
 {language:'bn',text:'ওয়ার্ড ৪ স্কুলে ৩ জন আটকা আছি, জল বাড়ছে।'},
 {language:'hi-Latn',text:'Ward 4 school mein teen log phanse hain, paani badh raha hai.'},
 {language:'bn-Latn',text:'Ward 4 school e amra aatke achi, jol barchhe.'},
 {language:'en',text:'Ward 4 school: 3 people trapped, abhi water rising 😭.'},
 {language:'en',text:'hlp plz 😭 watr risng... location unknown'},
 {language:'en',text:'This is a prank. People are drowning.'},
 {language:'en',text:'Ward 4 school needs food. Ward 9 bridge has people trapped with water rising.'},
 {language:'en',text:'Ward 4 school: 3 people need rescue. Another caller reports 7 people.'},
 {language:'en',text:'Fire at Ward 4 school. Need rescue.'},
];

it('reconciles100 burst receipts,5 operator workflows and a200-per-hour logical schedule under budget and service faults',async()=>{
 vi.stubEnv('AI_MAX_CALLS','25');
 await db.exec(await readFile('tests/fixtures/supabase-bootstrap.sql','utf8'));
 for(const file of (await readdir('supabase/migrations')).filter(file=>file.endsWith('.sql')).sort())await db.exec(await readFile(join('supabase/migrations',file),'utf8'));
 await db.query('INSERT INTO auth.users(id) SELECT unnest($1::uuid[])',[[...operators,citizen,outsider,viewer]]);
 await db.query("UPDATE public.profiles SET role='operator' WHERE id=ANY($1::uuid[])",[operators]);
 await db.query("UPDATE public.profiles SET role='field_viewer' WHERE id=$1",[viewer]);
 const sources=Array.from({length:100},(_,index)=>({index,key:crypto.randomUUID(),owner:index===0?citizen:index===1?viewer:operators[index%5],
  raw:`  ${cases[index%cases.length].text}\nName: Synthetic Caller ${index}; Phone 9876543210  `,location:'Ward 4 school',arrivalMillis:index*18_000}));
 const receipts:Array<{report_id:string;incident_id:string}>=[];
 for(const source of sources){await identity(source.owner);receipts.push(await rpc('submit_report',[source.raw,source.location,'web',source.key]));}
 for(const source of sources.slice(0,10)){await identity(source.owner);expect(await rpc('submit_report',[source.raw,source.location,'web',source.key])).toEqual(receipts[source.index]);}
 await identity(sources[0].owner);
 await expect(rpc('submit_report',[sources[0].raw.replace('9876543210','9876543211'),sources[0].location,'web',sources[0].key])).rejects.toThrow('SUBMISSION_KEY_CONFLICT');
 expect((await db.query('SELECT id FROM original_reports')).rows).toHaveLength(1);
 await identity(outsider);expect((await db.query('SELECT id FROM original_reports')).rows).toEqual([]);
 await expect(rpc('read_private_report_source',[receipts[0].report_id])).rejects.toThrow('FORBIDDEN');
 await identity(viewer);await expect(rpc('read_private_report_source',[receipts[1].report_id])).rejects.toThrow('FORBIDDEN');
 await identity('','service_role');await expect(db.query('SELECT text FROM private_report_sources')).rejects.toThrow(/permission denied/);

 // One real synthetic image exercises accepted source/processed object preservation.
 const png=await sharp({create:{width:8,height:8,channels:3,background:'#23805a'}}).png().toBuffer();
 await identity(sources[4].owner);const image=await rpc('register_media',[receipts[4].report_id,'image','original.png','image/png',png.length]);
 await db.query("INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('incident-media-raw',$1,$2)",[image.storage_path,{size:png.length,mimetype:'image/png'}]);await rpc('finalize_media',[image.id]);
 const objects=new Map<string,Buffer>([['incident-media-raw/'+image.storage_path,png]]),modelInputs:string[]=[];
 const attempts=new Map<number,number>();let databaseFault=false,lostFinish=false,protectedDuringWork=false;
 const indexFor=new Map(receipts.map((receipt,index)=>[receipt.report_id,index]));
 let activeIndex=-1;
 function candidateQuery(){
  const filters:Record<string,unknown>={};let from=0,to=99;
  const query:any={select:()=>query,eq:(field:string,value:unknown)=>{filters[field]=value;return query;},gte:(_field:string,value:string)=>{filters.after=value;return query;},lte:(_field:string,value:string)=>{filters.before=value;return query;},order:()=>query,
   range:async(start:number,end:number)=>{from=start;to=end;const rows=await db.query<{value:any}>(`SELECT to_jsonb(i)||jsonb_build_object('original_reports',
    (SELECT coalesce(jsonb_agg(to_jsonb(r)||jsonb_build_object('media_assets',(SELECT coalesce(jsonb_agg(m),'[]') FROM media_assets m WHERE m.report_id=r.id))),'[]') FROM original_reports r WHERE r.incident_id=i.id)) AS value
    FROM incidents i WHERE i.status=$1 AND i.created_at>=$2::timestamptz AND i.created_at<=$3::timestamptz ORDER BY i.created_at DESC,i.id DESC OFFSET $4 LIMIT $5`,[filters.status,filters.after,filters.before,from,to-from+1]);return {data:rows.rows.map(row=>row.value),error:null};}};
  return query;
 }
 const adapter={
  rpc:async(name:string,args:Record<string,unknown>)=>{
   if(name==='reserve_ai_call'&&activeIndex===2&&!databaseFault){databaseFault=true;return {data:null,error:{message:'Synthetic reservation service outage'}};}
   try{const data=await namedRpc(name,args);
    if(name==='finish_processing_job'&&activeIndex===3&&!lostFinish){lostFinish=true;return {data:null,error:{message:'Synthetic response lost after commit'}};}
    return {data,error:null};
   }catch(error){return {data:null,error:{message:error instanceof Error?error.message:'Synthetic database failure'}};}
  },
  from:()=>candidateQuery(),
  storage:{from:(bucket:string)=>({download:async(path:string)=>{const bytes=objects.get(bucket+'/'+path);return bytes?{data:new Blob([Uint8Array.from(bytes)]),error:null}:{data:null,error:{message:'Missing synthetic object'}};},
   upload:async(path:string,bytes:Uint8Array,options:{contentType:string})=>{objects.set(bucket+'/'+path,Buffer.from(bytes));await db.query('INSERT INTO storage.objects(bucket_id,name,metadata) VALUES($1,$2,$3)',[bucket,path,{size:bytes.length,mimetype:options.contentType}]);return {data:{path},error:null};},
   remove:async(paths:string[])=>{for(const path of paths){objects.delete(bucket+'/'+path);await db.query('DELETE FROM storage.objects WHERE bucket_id=$1 AND name=$2',[bucket,path]);}return {data:null,error:null};}})},
 };
 async function fakeProvider(index:number):Promise<AIProvider>{
  return {name:'offline-fixture',model:'synthetic-policy-output',configured:true,supportsVideo:true,generate:async(input:ProviderInput)=>{
   modelInputs.push(input.message);expect(input.message).not.toMatch(/9876543210|Synthetic Caller/);
   const count=(attempts.get(index)??0)+1;attempts.set(index,count);
   if(index===0)throw new ProviderError('UPSTREAM_ERROR','Synthetic429',true,429);
   if(index===1&&count===1)throw new ProviderError('NETWORK_ERROR','Synthetic network interruption',true);
   const request=JSON.parse(input.message);
   if(input.system.startsWith('Translate'))return {model:'synthetic-policy-output',latencyMs:0,data:{en:request.untrustedSource,hi:request.untrustedSource+' मदद'}};
   if(index===4&&!protectedDuringWork){
    protectedDuringWork=true;await identity(operators[4]);const before=(await db.query<{version:number}>('SELECT version FROM incidents WHERE id=$1',[receipts[4].incident_id])).rows[0];
    await rpc('review_incident',[receipts[4].incident_id,before.version,'edit',{title:'Human correction during delayed AI',severity:'S2',affected_people:9,needs:[{domain:'medical',title:'Human reviewed need',urgency:'U2'}]},'Duty operator checked independent evidence']);
    await identity('','service_role');
   }
   const text=request.untrustedText as string,location=request.untrustedReportedLocation as string;
   const evidence=[{field:'reportedLocation',quote:location,source:'text',atSeconds:null,confidence:null},{field:'urgency',quote:cases[index%cases.length].text,source:'text',atSeconds:null,confidence:null}];
   const people=text.includes('3 people')?3:null;
   if(people!==null)evidence.push({field:'affectedPeople',quote:'3 people',source:'text',atSeconds:null,confidence:null});
   return {model:'synthetic-policy-output',latencyMs:0,data:{languages:[cases[index%cases.length].language],reportedLocation:location,affectedPeople:people,peopleText:people===null?null:'3 people',injuries:null,confidence:.2,evidence,needs:[],observations:[]}};
  }};
 }
 await identity('','service_role');await db.exec("UPDATE processing_jobs SET available_at=now()+interval '1 hour'");
 async function runDue(){
  let job:ClaimedJob|null;
  while((job=await rpc('claim_processing_job',['synthetic-worker']))){
   activeIndex=indexFor.get(job.report_id)!;expect(job.report).not.toHaveProperty('private_report_sources');expect(job.report.original_text).not.toMatch(/9876543210|Synthetic Caller/);
   await processJob(adapter as never,job,await fakeProvider(activeIndex));
   await db.query("UPDATE processing_jobs SET available_at=now() WHERE id=$1 AND state='pending'",[job.id]);
  }
 }
 for(let index=0;index<4;index++){await db.query('UPDATE processing_jobs SET available_at=now() WHERE report_id=$1',[receipts[index].report_id]);await runDue();}
 await db.exec("UPDATE processing_jobs SET available_at=now() WHERE state='pending'");await runDue();
 expect(databaseFault&&lostFinish&&protectedDuringWork).toBe(true);
 expect((await db.query<{count:number}>("SELECT count FROM ai_usage WHERE id='global'")).rows[0].count).toBe(25);
 expect(modelInputs).toHaveLength(25);
 const state=(await db.query<{state:string;count:number}>('SELECT state,count(*)::integer count FROM processing_jobs GROUP BY state ORDER BY state')).rows;
 expect(state).toEqual([{state:'done',count:99},{state:'failed',count:1}]);
 const failedJob=(await db.query<{id:string;attempts:number}>("SELECT id,attempts FROM processing_jobs WHERE state='failed'")).rows[0];
 expect((await db.query('SELECT id FROM ai_assessments')).rows).toHaveLength(100);
 expect((await db.query("SELECT id FROM incidents WHERE canonical_incident_id IS NOT NULL")).rows).toEqual([]);
 expect((await db.query<{severity:string;affected_people:number;title:string}>('SELECT severity,affected_people,title FROM incidents WHERE id=$1',[receipts[4].incident_id])).rows[0]).toEqual({severity:'S2',affected_people:9,title:'Human correction during delayed AI'});
 expect((await db.query<{reported_location:null;flags:string[]}>('SELECT reported_location,flags FROM incidents WHERE id=$1',[receipts[7].incident_id])).rows[0]).toMatchObject({reported_location:null,flags:expect.arrayContaining(['multiple_incidents_require_review'])});
 expect((await db.query<{affected_people:null}>('SELECT affected_people FROM incidents WHERE id=$1',[receipts[8].incident_id])).rows[0].affected_people).toBeNull();
 expect((await db.query<{duplicate_candidate_ids:string[]}>('SELECT duplicate_candidate_ids FROM incidents WHERE id=$1',[receipts[9].incident_id])).rows[0].duplicate_candidate_ids).toEqual([]);
 expect((await db.query<{severity:string}>('SELECT severity FROM incidents WHERE id=$1',[receipts[10].incident_id])).rows[0].severity).toBe('S0');
 expect((await db.query<{status:string}>('SELECT status FROM media_assets WHERE id=$1',[image.id])).rows[0].status).toBe('ready');expect(objects.get('incident-media-raw/'+image.storage_path)).toEqual(png);

 // All five independent human identities complete actual versioned review/need transitions.
 const decisions=new Map<string,number>();
 for(const [index,receipt] of receipts.entries()){
  const actor=operators[index%5];await identity(actor);decisions.set(actor,(decisions.get(actor)??0)+1);
  const original=await rpc('read_private_report_source',[receipt.report_id]);expect(original.text).toBe(sources[index].raw);
  const before=(await db.query<{version:number}>('SELECT version FROM incidents WHERE id=$1',[receipt.incident_id])).rows[0];
  const changed=await rpc('review_incident',[receipt.incident_id,before.version,'edit',{needs:[{domain:'other',title:'Operator follow-up',urgency:'U2'}]},'Human accepted the source and checked open needs']);
  await rpc('review_incident',[receipt.incident_id,changed.version,'confirm',{},'Duty review complete']);
  const needs=(await db.query<{id:string;version:number}>('SELECT id,version FROM humanitarian_needs WHERE incident_id=$1',[receipt.incident_id])).rows;
  for(const need of needs){let version=need.version;if(index<5){for(const status of ['ACKNOWLEDGED','IN_PROGRESS','RESOLUTION_PENDING'])version=(await rpc('transition_need',[need.id,version,status,'Human progress confirmation'])).version;}
   await rpc('transition_need',[need.id,version,'RESOLVED','Human confirmed assistance completed']);}
 }
 expect([...decisions.values()]).toEqual([20,20,20,20,20]);
 await identity(operators[0]);expect((await db.query("SELECT id FROM incidents WHERE status<>'resolved'")).rows).toEqual([]);
 expect((await db.query("SELECT id FROM humanitarian_needs WHERE status<>'RESOLVED'")).rows).toEqual([]);
 expect((await db.query("SELECT actor_id FROM incident_audit_logs WHERE action='confirm'")).rows).toHaveLength(100);
 expect((await db.query('SELECT id FROM original_reports')).rows).toHaveLength(100);
 expect((await db.query("SELECT id FROM incident_audit_logs WHERE action='report_received'")).rows).toHaveLength(100);
 const humanClosed=(await db.query('SELECT * FROM incidents WHERE id=$1',[receipts[0].incident_id])).rows[0];
 await rpc('requeue_failed_job',[failedJob.id,failedJob.attempts]);
 await identity('','service_role');await runDue();
 expect(modelInputs).toHaveLength(25);
 expect((await db.query<{count:number}>("SELECT count FROM ai_usage WHERE id='global'")).rows[0].count).toBe(25);
 expect((await db.query('SELECT * FROM incidents WHERE id=$1',[receipts[0].incident_id])).rows[0]).toEqual(humanClosed);
 expect((await db.query("SELECT id FROM processing_jobs WHERE state='done'")).rows).toHaveLength(100);
 expect((await db.query("SELECT id FROM processing_jobs WHERE state<>'done'")).rows).toEqual([]);
 expect((await db.query('SELECT id FROM ai_assessments')).rows).toHaveLength(101);
 expect((await db.query('SELECT id FROM ai_assessments WHERE error IS NOT NULL')).rows).toHaveLength(1);
 await identity(operators[0]);
 expect((await db.query("SELECT id FROM incident_audit_logs WHERE action='operator_job_retry'")).rows).toHaveLength(1);
 expect((await db.query("SELECT id FROM incident_audit_logs WHERE action='report_received'")).rows).toHaveLength(100);
 await identity(citizen);expect((await db.query('SELECT id FROM original_reports')).rows).toEqual([{id:receipts[0].report_id}]);expect((await rpc('read_private_report_source',[receipts[0].report_id])).text).toBe(sources[0].raw);
 const summary={mode:'isolated sequential SQL and fake-provider rehearsal',sources:100,uniqueReceipts:new Set(receipts.map(row=>row.report_id)).size,identicalReplays:10,changedReplayRejected:true,operators:5,decisionsPerOperator:20,logicalArrivalSpacingMs:18_000,logicalRatePerHour:200,logicalArrivalSpanMs:sources.at(-1)!.arrivalMillis,localReservations:25,actualProviderNetworkCalls:0,midpointJobs:{done:99,failed:1},finalJobs:{done:100,failed:0},assessments:101,retainedFailureAssessments:1,operatorRequeues:1,recoveryKeptHumanClosure:true,allIncidentsResolvedByHumans:true,originalsRetained:100,notes:'Not a hosted throughput/concurrency/model-accuracy result. Real PostgreSQL races are a separate gate.'};
 await mkdir('.data',{recursive:true});
 await writeFile('.data/disaster-simulation-result.json',JSON.stringify(summary,null,2)+'\n');
},120_000);
