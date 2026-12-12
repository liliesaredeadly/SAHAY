import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';

it('rolls back installation if managed Storage row security is disabled', async () => {
  const installation = new PGlite();
  try {
    await installation.exec(await readFile(resolve('tests/fixtures/supabase-bootstrap.sql'), 'utf8'));
    await installation.exec('ALTER TABLE storage.objects DISABLE ROW LEVEL SECURITY');
    const migration = await readFile(resolve('supabase/migrations/202612070001_sahay.sql'), 'utf8');
    await expect(installation.exec(migration)).rejects.toThrow(/row level security enabled on storage\.objects/);
    await installation.exec('ROLLBACK');
    expect((await installation.query("SELECT to_regclass('public.profiles') AS profiles")).rows)
      .toEqual([{profiles: null}]);
  } finally {
    await installation.close();
  }
});

const owner='10000000-0000-4000-8000-000000000001',other='10000000-0000-4000-8000-000000000002',operator='10000000-0000-4000-8000-000000000003';
let db:PGlite;
async function asUser(id:string,role='authenticated'){
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role',$2,false)",[id,role]);
  await db.exec(`SET ROLE ${role}`);
}
async function rpc(name:string,args:unknown[]=[]):Promise<any>{
  const result=await db.query<{value:any}>(`SELECT public.${name}(${args.map((_,index)=>'$'+(index+1)).join(',')}) AS value`,args);
  return result.rows[0].value;
}
async function submit(text='Help at Ward 4 school',location:string|null='Ward 4 school'){
  return rpc('submit_report',[text,location,'web',crypto.randomUUID()]);
}
async function incident(id:string){return (await db.query<any>('SELECT * FROM incidents WHERE id=$1',[id])).rows[0];}
async function aiResult(job:any,overrides:Record<string,unknown>={}){
  return rpc('finish_processing_job',[job.id,job.attempts,{title:'Reported flood',disaster_domain:'flood',severity:'S1',reported_location:'Ward 4 school',affected_people:3,confidence:.8,explanation:'Source requests help',flags:[],evidence:[{field:'location',quote:'Ward 4 school',source:'text',at_seconds:null}],language:['en'],normalized_text:null,needs:[{domain:'rescue_evacuation',title:'Boat assistance',urgency:'U1',confidence:.8,explanation:'Requested help',evidence:[]},{domain:'food_water',title:'Drinking water',urgency:'U2',confidence:.7,explanation:'Requested water',evidence:[]}],suggestions:[],...overrides},null]);
}

describe('Supabase transactional and role boundary',()=>{
  beforeAll(async()=>{
    db=new PGlite();
    await db.exec(await readFile(resolve('tests/fixtures/supabase-bootstrap.sql'),'utf8'));
    for(const file of (await readdir(resolve('supabase/migrations'))).filter(file=>file.endsWith('.sql')).sort())await db.exec(await readFile(resolve('supabase/migrations',file),'utf8'));
  },30000);
  beforeEach(async()=>{
    await db.exec('RESET ROLE');
    await db.exec('TRUNCATE auth.users CASCADE');
    await db.exec('TRUNCATE storage.objects,rate_limits,ai_usage');
    await db.query("INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES($1,'owner@example.test','{\"role\":\"administrator\"}'),($2,'other@example.test','{}'),($3,'operator@example.test','{}')",[owner,other,operator]);
    await db.query("UPDATE profiles SET role='operator' WHERE id=$1",[operator]);
    await db.query("UPDATE profiles SET role='field_viewer' WHERE id IN ($1,$2)",[owner,other]);
    await asUser(owner);
  });
  afterAll(async()=>{await db?.close();});

  it('keeps a disputed machine-assessed location unknown while preserving the submitted location',async()=>{
    const row=await submit('A caller reports Ward 2 bridge','Ward 5 school');
    await asUser('','service_role');
    const job=await rpc('claim_processing_job',[crypto.randomUUID()]);
    await aiResult(job,{reported_location:null,flags:['conflicting_reported_location'],field_assessments:{reportedLocation:{status:'conflicting',confidence:null}}});
    expect((await incident(row.incident_id)).reported_location).toBeNull();
    expect((await db.query('SELECT reported_location FROM original_reports WHERE id=$1',[row.report_id])).rows[0]).toEqual({reported_location:'Ward 5 school'});
    const saved=await db.query<{result:{field_assessments:unknown}}>('SELECT result FROM ai_assessments WHERE report_id=$1',[row.report_id]);
    expect(saved.rows[0].result.field_assessments).toMatchObject({reportedLocation:{status:'conflicting',confidence:null}});
  });

  async function recordTeam(capacity:number) {
    return rpc('record_resource_capacity',[null,null,{kind:'team',name:'Clinic team',base:'Ward 4 school',unit:'teams',needDomain:'medical'},capacity,'Roster checked in person']);
  }
  async function assessMedicalIncident() {
    const {incident_id:id}=await submit();
    const edited=await rpc('review_incident',[id,1,'edit',{disaster_domain:'flood',severity:'S2',needs:[{domain:'medical',title:'Medical support',urgency:'U1'}]},'Checked original report']);
    const verified=await rpc('review_incident',[id,edited.version,'confirm',{},'Evidence checked']);
    const need=(await db.query<any>('SELECT * FROM humanitarian_needs WHERE incident_id=$1',[id])).rows[0];
    return {id,need,version:verified.version};
  }
  it('reserves only matched available capacity after approval, fences double approval and releases on need resolution',async()=>{
    await asUser(operator);
    const team=await recordTeam(1), first=await assessMedicalIncident(), second=await assessMedicalIncident();
    const approve=(target:typeof first,version=target.version)=>rpc('review_incident',[target.id,version,'approve_resource',{needId:target.need.id,resourceId:team.id,quantity:1},'Operator approved roster hold']);
    expect((await rpc('incident_resource_plan',[first.id])).resources[0]).toMatchObject({available:1,reserved:0});
    const assigned=await approve(first);
    expect(assigned.response_stage).toBe('assigned');
    await expect(approve(first)).rejects.toThrow('VERSION_CONFLICT');
    await expect(approve(first,assigned.version)).rejects.toThrow('ALREADY_RESERVED');
    await expect(approve(second)).rejects.toThrow('INSUFFICIENT_CAPACITY');
    const active=await rpc('review_incident',[first.id,assigned.version,'start_response',{},'Clinic confirmed work began']);
    expect(active.response_stage).toBe('in_progress');
    const plan=await rpc('incident_resource_plan',[first.id]);
    expect(plan.resources[0]).toMatchObject({available:0,reserved:1});
    await expect(rpc('record_resource_capacity',[team.id,plan.resources[0].version,null,0,'Roster update'])).rejects.toThrow('CAPACITY_RESERVED');
    await rpc('transition_need',[first.need.id,first.need.version,'RESOLVED','Clinician confirmed completion']);
    expect(await incident(first.id)).toMatchObject({status:'resolved',response_stage:null});
    expect((await rpc('incident_resource_plan',[first.id])).reservations).toEqual([]);
    expect((await approve(second)).response_stage).toBe('assigned');
    const audit=(await db.query<any>("SELECT action, actor_id FROM incident_audit_logs WHERE action IN ('approve_resource','reservation_released','start_response')")).rows;
    expect(audit).toHaveLength(4);
    expect(audit.every(entry=>entry.actor_id===operator)).toBe(true);
  });
  it('safely rejects and reopens an unassigned report and never reactivates an old reservation',async()=>{
    const {incident_id:id}=await submit();
    await asUser(operator);
    const rejected=await rpc('review_incident',[id,1,'reject',{},'Uncorroborated report']);
    expect(rejected.status).toBe('rejected');
    await expect(rpc('review_incident',[id,rejected.version,'confirm',{},null])).rejects.toThrow('REOPEN_REQUIRED');
    const reopened=await rpc('review_incident',[id,rejected.version,'reopen',{},'New source came in']);
    expect(reopened).toMatchObject({status:'active',verification_status:'needs_verification',response_stage:null});
    const escalated=await rpc('review_incident',[id,reopened.version,'escalate',{},'Second staff review requested']);
    expect(escalated.escalated_at).toBeTruthy();
    const team=await recordTeam(1), target=await assessMedicalIncident();
    const assigned=await rpc('review_incident',[target.id,target.version,'approve_resource',{needId:target.need.id,resourceId:team.id,quantity:1},'Approved by duty operator']);
    const closed=await rpc('review_incident',[target.id,assigned.version,'reject',{},'Source withdrawn']);
    await rpc('review_incident',[target.id,closed.version,'reopen',{},'Updated source']);
    const plan=await rpc('incident_resource_plan',[target.id]);
    expect(plan.reservations).toEqual([]);
    expect(plan.resources[0].available).toBe(1);
  });
  it('requires verified needs and matching inventory, preserves independent needs and handles explicit release',async()=>{
    await asUser(operator);
    const team=await recordTeam(2), first=await assessMedicalIncident();
    const edited=await rpc('review_incident',[first.id,first.version,'edit',{needs:[{domain:'food_water',title:'Water',urgency:'U2'}]},'New independent request']);
    const changes={needId:first.need.id,resourceId:team.id,quantity:1};
    await expect(rpc('review_incident',[first.id,edited.version,'approve_resource',changes,'Approve capacity'])).rejects.toThrow('VERIFICATION_REQUIRED');
    const water=(await db.query<any>("SELECT * FROM humanitarian_needs WHERE incident_id=$1 AND domain='food_water'",[first.id])).rows[0];
    const confirmed=await rpc('review_incident',[first.id,edited.version,'confirm',{},null]);
    await expect(rpc('review_incident',[first.id,confirmed.version,'approve_resource',{...changes,needId:water.id},'Approve capacity'])).rejects.toThrow('CAPABILITY_MISMATCH');
    await rpc('review_incident',[first.id,confirmed.version,'approve_resource',changes,'Approve capacity']);
    await rpc('transition_need',[water.id,water.version,'RESOLVED','Water delivery confirmed']);
    const current=await incident(first.id), plan=await rpc('incident_resource_plan',[first.id]);
    expect(current).toMatchObject({status:'active',response_stage:'assigned'});
    expect(plan.reservations).toHaveLength(1);
    const released=await rpc('review_incident',[first.id,current.version,'release_resource',{reservationId:plan.reservations[0].id},'Team availability changed']);
    expect(released.response_stage).toBeNull();
    await expect(rpc('review_incident',[first.id,released.version,'release_resource',{reservationId:plan.reservations[0].id},'Repeat release'])).rejects.toThrow('RESERVATION_UNAVAILABLE');
    expect((await rpc('incident_resource_plan',[first.id])).resources[0].available).toBe(2);
  });
  it('denies private inventory and operational mutations to citizens and field viewers, and fences capacity edits',async()=>{
    await asUser(operator);
    const item=await recordTeam(3), report=await assessMedicalIncident();
    const update=await rpc('record_resource_capacity',[item.id,item.version,null,4,'Updated roster']);
    expect(update.available).toBe(4);
    await expect(rpc('record_resource_capacity',[item.id,item.version,null,3,'Stale roster'])).rejects.toThrow('VERSION_CONFLICT');
    const citizen=crypto.randomUUID();
    await db.exec('RESET ROLE');
    await db.query('INSERT INTO auth.users(id) VALUES ($1)',[citizen]);
    for (const actor of [owner,citizen]) {
      await asUser(actor);
      expect((await db.query('SELECT * FROM response_resources')).rows).toEqual([]);
      await expect(rpc('incident_resource_plan',[report.id])).rejects.toThrow('FORBIDDEN');
      await expect(recordTeam(5)).rejects.toThrow('FORBIDDEN');
      await expect(rpc('review_incident',[report.id,report.version,'escalate',{},'Unauthorized change'])).rejects.toThrow('FORBIDDEN');
      await expect(rpc('release_response_holds',[report.id,null,null,'Unauthorized release'])).rejects.toThrow(/permission denied/);
      await expect(rpc('review_incident_assessment',[report.id,report.version,'confirm',{},null])).rejects.toThrow(/permission denied/);
    }
  });
  it('releases a linked source reservation and makes its original need actionable on the canonical incident',async()=>{
    await asUser(operator);
    const team=await recordTeam(1), child=await assessMedicalIncident(), canonical=await assessMedicalIncident();
    const approved=await rpc('review_incident',[child.id,child.version,'approve_resource',{resourceId:team.id,needId:child.need.id,quantity:1},'Hold for the source report']);
    const original=(await db.query('SELECT original_text FROM original_reports WHERE incident_id=$1',[child.id])).rows;
    const linked=await rpc('link_duplicate',[child.id,canonical.id,approved.version,'Compared source place, event and reporting times']);
    expect(linked.canonical_incident_id).toBe(canonical.id);
    expect((await rpc('incident_resource_plan',[canonical.id])).resources[0].available).toBe(1);
    expect((await db.query('SELECT original_text FROM original_reports WHERE incident_id=$1',[child.id])).rows).toEqual(original);
    await expect(rpc('review_incident',[child.id,linked.version,'approve_resource',{resourceId:team.id,needId:child.need.id,quantity:1},'Hold on child'])).rejects.toThrow('CANONICAL_LINK_CONFLICT');
    const current=await incident(canonical.id);
    expect((await rpc('review_incident',[canonical.id,current.version,'approve_resource',{resourceId:team.id,needId:child.need.id,quantity:1},'Canonical operator checked need'])).response_stage).toBe('assigned');
  });

  it('caps repeated worker crashes, preserves the source and allows one audited retry of a failed generation',async()=>{
    const row=await submit('Synthetic exercise needs water',null);
    await expect(rpc('processing_overview')).rejects.toThrow(/FORBIDDEN/);
    await expect(rpc('note_worker_pulse',[crypto.randomUUID(),true])).rejects.toThrow(/permission denied/);
    await asUser('','service_role');
    const worker=crypto.randomUUID();
    await rpc('note_worker_pulse',[worker,true]);
    let job;
    for(let attempt=1;attempt<=3;attempt++){
      job=await rpc('claim_processing_job',[worker]);
      expect(job.retry_count).toBe(attempt);
      await db.query("UPDATE processing_jobs SET lease_until=now()-interval '1 second' WHERE id=$1",[job.id]);
    }
    expect(await rpc('claim_processing_job',[worker])).toBeNull();
    expect(await aiResult(job)).toMatchObject({applied:false});
    await asUser(operator);
    const monitor=await rpc('processing_overview');
    expect(monitor).toMatchObject({workers:1,configuredWorkers:1,queue:{failed:1},reclaimed:2,completed:0,
      failed:1,recovered:0,recoverySample:1,p95Millis:null});
    expect(monitor.deadLetters).toEqual([expect.objectContaining({id:job.id,generation:job.attempts})]);
    expect(monitor.events.map((e:any)=>e.event)).toEqual(['failed','reclaimed','reclaimed','claimed','queued']);
    expect(JSON.stringify(monitor)).not.toContain('needs water');
    await rpc('requeue_failed_job',[job.id,job.attempts]);
    await expect(rpc('requeue_failed_job',[job.id,job.attempts])).rejects.toThrow(/VERSION_CONFLICT/);
    const audit=await db.query('SELECT actor_id FROM incident_audit_logs WHERE action=$1',['operator_job_retry']);
    expect(audit.rows).toEqual([{actor_id:operator}]);
    await asUser(owner);
    expect((await db.query('SELECT original_text,processing_status FROM original_reports WHERE id=$1',[row.report_id])).rows)
      .toEqual([{original_text:'Synthetic exercise needs water',processing_status:'queued'}]);
  });

  it('measures actual completed retries and keeps existing translations after a failure-only assessment',async()=>{
    const row=await submit();
    await asUser('','service_role');
    const first=await rpc('claim_processing_job',['worker']);
    await rpc('retry_processing_job',[first.id,first.attempts,'Temporary outage',1]);
    await db.query('UPDATE processing_jobs SET available_at=now() WHERE id=$1',[first.id]);
    const second=await rpc('claim_processing_job',['worker']);
    const translations={texts:{en:'Water requested'},provenance:'machine'};
    await aiResult(second,{translations,model_run:{model:'fixture',latencyMs:41}});
    await asUser(operator);
    const overview=await rpc('processing_overview');
    expect(overview).toMatchObject({completed:1,recovered:1,recoverySample:1,failed:0,inferenceP95Millis:41,queue:{done:1}});
    expect(overview.p95Millis).toBeGreaterThanOrEqual(0);
    await rpc('retry_report',[row.report_id]);
    await asUser('','service_role');
    const last=await rpc('claim_processing_job',['worker']);
    await rpc('finish_processing_job',[last.id,last.attempts,null,'Temporary failure']);
    await asUser(owner);
    expect((await db.query<any>('SELECT translations FROM original_reports WHERE id=$1',[row.report_id])).rows[0].translations).toEqual(translations);
  });

  it('reuses an owner’s attachment slot and recovers a stored object and a lost finalize response',async()=>{
    const {report_id}=await submit(), key=crypto.randomUUID();
    const args=[report_id,'image','source.png','image/png',10,key];
    const asset=await rpc('register_offline_media',args);
    expect(asset).toMatchObject({uploaded:false,object_present:false});
    expect(await rpc('register_offline_media',args)).toEqual(asset);
    await expect(rpc('register_offline_media',[...args.slice(0,4),11,key])).rejects.toThrow(/CONFLICT/);
    await asUser(other);
    await expect(rpc('register_offline_media',args)).rejects.toThrow(/FORBIDDEN/);
    await asUser(operator);
    await expect(rpc('register_offline_media',args)).rejects.toThrow(/FORBIDDEN/);
    await asUser(owner);
    await db.query("INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('incident-media-raw',$1,$2)",[asset.storage_path,{size:10,mimetype:'image/png'}]);
    expect(await rpc('register_offline_media',args)).toMatchObject({id:asset.id,object_present:true,uploaded:false});
    await rpc('finalize_media',[asset.id]);
    expect(await rpc('register_offline_media',args)).toMatchObject({id:asset.id,uploaded:true});
    expect((await db.query('SELECT id FROM media_assets WHERE report_id=$1',[report_id])).rows).toEqual([{id:asset.id}]);
  });

  it('compares the first human-confirmed priority with the actual model tier once',async()=>{
    const row=await submit();
    await asUser('','service_role');
    const job=await rpc('claim_processing_job',['worker']);
    await aiResult(job,{severity:'S3',needs:[],model_run:{provider:'fixture',model:'fixture',latencyMs:17}});
    await asUser(operator);
    const assessed=await incident(row.incident_id);
    const edit=await rpc('review_incident',[row.incident_id,assessed.version,'edit',{
      needs:[{domain:'life_safety',title:'Immediate help',urgency:'U0'}]
    },'Operator checked the exercise']);
    const confirmed=await rpc('review_incident',[row.incident_id,edit.version,'confirm',{},'Exercise review']);
    await rpc('review_incident',[row.incident_id,confirmed.version,'confirm',{},'Same review']);
    expect(await rpc('processing_overview')).toMatchObject({reviewed:1,agreed:0,reviewedCritical:1,missedCritical:1,falseEscalations:0});
  });

  it('retains regional preferences across replay and commits translations only for the fenced report', async () => {
    const key=crypto.randomUUID(), row=await rpc('submit_localized_report',['मदत हवी',null,'web',key,'MH','mr']);
    await expect(rpc('submit_localized_report',['Retry',null,'web',key,'WB','bn'])).rejects.toThrow(/SUBMISSION_KEY_CONFLICT/);
    expect(await rpc('submit_localized_report',['मदत हवी',null,'web',key,'MH','mr'])).toEqual(row);
    await asUser('','service_role');
    const job=await rpc('claim_processing_job',['worker-locales']);
    expect(job.report).toMatchObject({language_region:'MH',regional_language:'mr'});
    const translations={region:'MH',regionalLanguage:'mr',provenance:'machine',texts:{en:'Need help',hi:'मदद चाहिए',mr:'मदत हवी'}};
    expect(await aiResult({...job,attempts:job.attempts+1},{translations})).toMatchObject({applied:false});
    await aiResult(job,{translations});
    await asUser(owner);
    expect((await db.query<any>('SELECT original_text,translations FROM original_reports WHERE id=$1',[row.report_id])).rows[0])
      .toEqual({original_text:'मदत हवी',translations});
    await asUser(other);
    expect((await db.query('SELECT id FROM original_reports WHERE id=$1',[row.report_id])).rows).toHaveLength(0);
  });

  it('ignores signup role metadata and denies direct self-promotion',async()=>{
    const citizen=crypto.randomUUID();
    await db.exec('RESET ROLE');
    await db.query("INSERT INTO auth.users (id,raw_user_meta_data) VALUES ($1,jsonb_build_object('role','administrator'))",[citizen]);
    await asUser(citizen);
    expect((await db.query<any>('SELECT role FROM profiles WHERE id=$1',[citizen])).rows[0].role).toBe('citizen');
    await expect(db.query("UPDATE profiles SET role='administrator' WHERE id=$1",[citizen])).rejects.toThrow(/permission denied/);
    await expect(rpc('admin_set_role',[citizen,'administrator','Promote myself'])).rejects.toThrow(/FORBIDDEN/);
  });
  it('keeps alert areas private and fences opt-in, duplicate weather sends, cancellation and revocation',async()=>{
    await rpc('save_weather_area',['West Bengal','Kolkata','bn',22.594,88.369]);
    await expect(rpc('set_weather_sms',[true])).rejects.toThrow('VERIFY_PHONE_FIRST');
    const endpoint='https://fcm.googleapis.com/fcm/send/test';
    const keys={auth:'a'.repeat(22),p256dh:'a'.repeat(87)};
    await expect(rpc('set_weather_device',['https://example.invalid/endpoint',keys])).rejects.toThrow('INVALID_DEVICE');
    await rpc('set_weather_device',[endpoint,keys]);
    expect(await rpc('weather_channel_status',[endpoint])).toEqual({push:true,sms:false});
    await asUser(other);
    expect((await db.query('SELECT district FROM weather_areas')).rows).toEqual([]);
    await expect(db.query('SELECT * FROM weather_devices')).rejects.toThrow(/permission denied/);
    await expect(rpc('weather_recipient_page',[null,20])).rejects.toThrow(/permission denied/);
    await asUser('','service_role');
    const row=(await db.query<any>('SELECT * FROM weather_recipient_page(NULL,20)')).rows[0];
    const issued=new Date().toISOString();
    const claim=(event:string,hash:string,cancel:boolean,refs:string[]=[])=>rpc('claim_weather_notice',[owner,row.version,row.devices[0].id,event,hash,issued,cancel,refs,event]);
    expect(await claim('unseen','cancel',true)).toBeNull();
    const lease=await claim('initial','warning',false);
    expect(lease).toBeTruthy();
    expect(await claim('initial','warning',false)).toBeNull();
    await rpc('finish_weather_notice',[lease,'warning',issued,true]);
    expect(await claim('initial','warning',false)).toBeNull();
    expect(await claim('official-cancel','ended',true,['initial'])).toBeTruthy();
    await asUser(owner);
    await rpc('forget_weather_area');
    await asUser('','service_role');
    expect((await db.query('SELECT * FROM weather_recipient_page(NULL,20)')).rows).toHaveLength(0);
    expect(await claim('later','urgent',false)).toBeNull();
  });
  it('requires fresh SMS consent for a changed verified phone and respects withdrawal',async()=>{
    await rpc('save_weather_area',['West Bengal','Kolkata','bn',null,null]);
    async function setConfirmedPhone(number:string) {
      await db.exec('RESET ROLE');
      await db.query('UPDATE auth.users SET phone=$1,phone_confirmed_at=now() WHERE id=$2',[number,owner]);
    }
    await setConfirmedPhone('910000000001');
    await asUser('','service_role');
    const recipients=()=>db.query<{version:string}>('SELECT version FROM weather_recipient_page(NULL,20)');
    const claim=(version:string)=>rpc('claim_weather_notice',[owner,version,'sms','rain','first',new Date().toISOString(),false,[],'bulletin']);
    expect((await recipients()).rows).toHaveLength(0);
    await asUser(owner);
    await rpc('set_weather_sms',[true]);
    await asUser('','service_role');
    const original=(await recipients()).rows[0].version;
    expect(await claim(original)).toBeTruthy();
    await setConfirmedPhone('910000000002');
    await asUser('','service_role');
    expect(await rpc('claim_weather_notice',[owner,original,'sms','new-rain','new',new Date().toISOString(),false,[],'new-bulletin'])).toBeNull();
    await asUser(owner);
    await rpc('set_weather_sms',[false]);
    await asUser('','service_role');
    expect((await recipients()).rows).toHaveLength(0);
  });
  it('records a staff request at signup and grants operator access only after administrator approval',async()=>{
    const applicant=crypto.randomUUID();
    await db.exec('RESET ROLE');
    await db.query('INSERT INTO auth.users(id,raw_user_meta_data) VALUES($1,$2)',
      [applicant,{registration_workspace:'control_room',role:'administrator'}]);
    await db.query("UPDATE profiles SET role='administrator' WHERE id=$1",[other]);
    const profile=async()=> (await db.query('SELECT role,control_room_requested_at IS NOT NULL AS pending FROM profiles WHERE id=$1',[applicant])).rows[0];
    await asUser(applicant);
    expect(await profile()).toEqual({role:'citizen',pending:true});
    await expect(rpc('approve_control_room_request',[applicant,'self'])).rejects.toThrow('FORBIDDEN');
    await asUser(operator);
    await expect(rpc('approve_control_room_request',[applicant,'operator attempt'])).rejects.toThrow('FORBIDDEN');
    await asUser(other);
    await expect(rpc('approve_control_room_request',[applicant,'   '])).rejects.toThrow('NOTES_REQUIRED');
    await rpc('approve_control_room_request',[applicant,'Confirmed with shift supervisor']);
    expect(await profile()).toEqual({role:'operator',pending:false});
    await expect(rpc('approve_control_room_request',[applicant,'Repeat'])).rejects.toThrow(/no longer pending/);
  });
  it('shares only distance-banded summaries of nearby confirmed and located active incidents',async()=>{
    const citizen=crypto.randomUUID();
    await db.exec('RESET ROLE');
    await db.query('INSERT INTO auth.users(id) VALUES($1)',[citizen]);
    async function insert(lat:number,lon:number,state='active',verification='confirmed',located=true,canonical:string|null=null){
      const row=await db.query<{id:string}>(`INSERT INTO incidents(created_by,title,reported_location,
        disaster_domain,severity,status,verification_status,location_verified,latitude,longitude,canonical_incident_id)
        VALUES($1,'Private source','Private address','flood','S2',$2,$3,$4,$5,$6,$7) RETURNING id`,
        [other,state,verification,located,lat,lon,canonical]);
      return row.rows[0].id;
    }
    const primary=await insert(22.59,88.37);
    await insert(22.62,88.37); await insert(22.6798,88.37); await insert(22.681,88.37);
    await insert(22.59,88.37,'resolved'); await insert(22.59,88.37,'active','needs_verification');
    await insert(22.59,88.37,'active','confirmed',false);
    await insert(22.59,88.37,'active','confirmed',true,primary);
    await insert(0,-179.99);
    await asUser(citizen);
    const search=(lat:number|null,lon:number)=>db.query('SELECT * FROM nearby_citizen_reports($1,$2)',[lat,lon]);
    expect((await search(22.59,88.37)).rows).toEqual([2,5,10].map(distance_band=>({category:'flood',severity:'S2',distance_band})));
    expect((await search(0,179.99)).rows).toHaveLength(1);
    expect((await search(0,0)).rows).toEqual([]);
    expect((await db.query('SELECT id FROM incidents WHERE id=$1',[primary])).rows).toEqual([]);
    await expect(search(null,0)).rejects.toThrow('Invalid coordinates');
    await expect(search(91,0)).rejects.toThrow('Invalid coordinates');
    await asUser('','anon');
    await expect(search(22.59,88.37)).rejects.toThrow(/permission denied/);
  });
  it('shows citizens only their own masked receipt and its updated review status',async()=>{
    const foreign=await submit('Other household',null);
    const citizen=crypto.randomUUID();
    await db.exec('RESET ROLE');
    await db.query('INSERT INTO auth.users (id) VALUES ($1)',[citizen]);
    await asUser(citizen);
    const own=await submit('Need water. Call 9876543210',null);
    const receipts=async()=> (await db.query('SELECT * FROM my_report_receipts(0)')).rows;
    expect(await receipts()).toEqual([expect.objectContaining({id:own.report_id,review_status:'received',place:null,attachment_count:0})]);
    expect(JSON.stringify(await receipts())).not.toContain('9876543210');
    await expect(rpc('review_incident',[own.incident_id,1,'confirm',{},null])).rejects.toThrow(/FORBIDDEN/);
    await asUser(operator);
    for(const row of [foreign,own]) await rpc('review_incident',[row.incident_id,1,'confirm',{},'Verified']);
    await asUser(citizen);
    expect(await receipts()).toEqual([expect.objectContaining({id:own.report_id,review_status:'reviewed'})]);
    expect((await db.query('SELECT id FROM incidents')).rows).toHaveLength(0);
    expect((await db.query('SELECT id FROM original_reports')).rows).toEqual([{id:own.report_id}]);
    expect((await db.query('SELECT id FROM incident_audit_logs')).rows).toHaveLength(0);
    await asUser(other);
    expect(await receipts()).toEqual([]);
    expect((await db.query('SELECT id FROM incidents')).rows).toHaveLength(2);
  });
  it('masks private contacts even through direct authenticated database RPC calls',async()=>{
    const created=await submit('Name: Asha Das; help for 3 people. Contact +91 98765 43210, asha@example.test',null);
    const rows=await db.query<any>('SELECT original_text FROM original_reports WHERE id=$1',[created.report_id]);
    expect(rows.rows[0].original_text).not.toMatch(/Asha Das|98765|asha@example/);
    expect(rows.rows[0].original_text).toContain('3 people');
  });
  it('masks labelled names and contact identifiers with Indic digits while preserving people counts',async()=>{
    const created=await submit('नाम: आशा दास; ३ लोग; फोन ९८७६५ ४३२१०; आधार १२३४ ५६७८ ९०१२; PAN ABCDE1234F; নাম: আশা দাস; ৪ জন; ফোন ৯৮৭৬৫ ৪৩২১০; contact +1 212 555 0199','Ward 4 school; asha@example.test');
    const source=(await db.query<any>('SELECT original_text,reported_location FROM original_reports WHERE id=$1',[created.report_id])).rows[0];
    expect(JSON.stringify(source)).not.toMatch(/आशा दास|আশা দাস|९८७६५|৯৮৭৬৫|१२३४|ABCDE1234F|212 555|asha@example/);
    expect(source.original_text).toContain('३ लोग');expect(source.original_text).toContain('৪ জন');
    expect((await incident(created.incident_id)).reported_location).toContain('[EMAIL]');
    await expect(rpc('mask_pii',['contact 9876543210'])).rejects.toThrow(/permission denied/);
    await expect(rpc('mask_json',[{contact:'9876543210'}])).rejects.toThrow(/permission denied/);
  });
  it('masks nested operator changes, attachment names, human notes and audit details at persistence',async()=>{
    const created=await submit();const otherIncident=await submit();
    const media=await rpc('register_media',[created.report_id,'image','contact_9876543210.png','image/png',100]);
    expect((await db.query<any>('SELECT filename FROM media_assets WHERE id=$1',[media.id])).rows[0].filename).not.toContain('9876543210');
    await asUser(operator);
    const notes='Contact 9876543210; Name: Asha Das; asha@example.test';
    const changed=await rpc('review_incident',[created.incident_id,1,'edit',{disaster_domain:'flood',title:'Call 9876543210',explanation:'फोन ९८७६५ ४३२१०',needs:[{domain:'medical',title:'Call 9876543210',urgency:'U1',explanation:'Name: Asha Das'}],extra:{'asha@example.test':['9876543210',{contact:'৯৮৭৬৫ ৪৩২১০'}]}},notes]);
    const confirmed=await rpc('review_incident',[created.incident_id,changed.version,'confirm',{},notes]);
    const need=(await db.query<any>('SELECT * FROM humanitarian_needs WHERE incident_id=$1',[created.incident_id])).rows[0];
    await rpc('transition_need',[need.id,need.version,'RESOLVED',notes]);
    await rpc('review_incident',[otherIncident.incident_id,1,'edit',{disaster_domain:'flood'},notes]);
    const current=await incident(created.incident_id);
    await rpc('link_duplicate',[otherIncident.incident_id,created.incident_id,2,notes]);
    const persisted=JSON.stringify({incident:await incident(created.incident_id),needs:(await db.query('SELECT * FROM humanitarian_needs')).rows,audit:(await db.query('SELECT * FROM incident_audit_logs')).rows,verification:(await db.query('SELECT * FROM verification_records')).rows,resolution:(await db.query('SELECT * FROM resolution_records')).rows,links:(await db.query('SELECT * FROM duplicate_links')).rows});
    expect(persisted).not.toMatch(/9876543210|९८७६५|৯৮৭৬৫|Asha Das|asha@example/);
    expect(confirmed.verification_status).toBe('confirmed');expect(current.status).toBe('resolved');
    expect((await db.query<any>("SELECT actor_id FROM incident_audit_logs WHERE action='edit'")).rows.every(row=>row.actor_id===operator)).toBe(true);
  });
  it('marks a confirmed incident for verification without confirming it again or demanding an optional note',async()=>{
    const created=await submit();await asUser(operator);
    const confirmed=await rpc('review_incident',[created.incident_id,1,'confirm',{},null]);
    const marked=await rpc('review_incident',[created.incident_id,confirmed.version,'mark_verification',{},null]);
    expect(marked.verification_status).toBe('needs_verification');
  });
  it('retains an empty original text for a media-only report without inventing a caption',async()=>{
    const created=await submit('',null);
    expect((await db.query<any>('SELECT original_text FROM original_reports WHERE id=$1',[created.report_id])).rows[0].original_text).toBe('');
    expect(await incident(created.incident_id)).toMatchObject({title:'Report awaiting assessment',severity:null,reported_location:null});
  });
  it('accepts the bounded API text/location limits and updates only the authenticated profile name',async()=>{
    const created=await submit('x'.repeat(12000),'L'.repeat(300));expect(created.report_id).toBeTruthy();
    await expect(submit('x'.repeat(12001))).rejects.toThrow(/INVALID_INPUT/);
    const profile=await rpc('update_profile',['Field reviewer']);expect(profile).toMatchObject({id:owner,display_name:'Field reviewer',role:'field_viewer'});
    await expect(rpc('update_profile',[' '])).rejects.toThrow(/INVALID_PROFILE/);
  });
  it('atomically admits one source and job, masks access by ownership, and rejects nonoperator review',async()=>{
    const key=crypto.randomUUID();
    const created=await rpc('submit_report',['Help','Ward 4 school','web',key]);
    await expect(rpc('submit_report',['Changed retry','Another location','web',key])).rejects.toThrow(/SUBMISSION_KEY_CONFLICT/);
    expect(await rpc('submit_report',['Help','Ward 4 school','web',key])).toEqual(created);
    expect((await db.query<any>('SELECT original_text FROM original_reports')).rows).toEqual([{original_text:'Help'}]);
    await expect(rpc('review_incident',[created.incident_id,1,'confirm',{},null])).rejects.toThrow(/FORBIDDEN/);
    await asUser(other);
    expect((await db.query('SELECT id FROM original_reports')).rows).toEqual([]);
    expect((await db.query('SELECT id FROM incidents')).rows).toEqual([]);
    await asUser(operator);await rpc('review_incident',[created.incident_id,1,'confirm',{},'Reviewed']);
    await asUser(other);
    expect((await db.query('SELECT id FROM incidents')).rows).toHaveLength(1);
    expect((await db.query('SELECT id FROM original_reports')).rows).toEqual([]);
    await expect(db.query("UPDATE incidents SET status='resolved'")).rejects.toThrow(/permission denied/);
  });
  it('uses optimistic versions and keeps confirmed human facts when AI completes later',async()=>{
    const created=await submit();
    await asUser('', 'service_role');const job=await rpc('claim_processing_job',['fixture']);
    await asUser(operator);
    const edited=await rpc('review_incident',[created.incident_id,1,'edit',{severity:'S0',affected_people:9,title:'Human reviewed'},'Checked source']);
    await expect(rpc('review_incident',[created.incident_id,1,'confirm',{},'Reviewed'])).rejects.toThrow(/VERSION_CONFLICT/);
    await rpc('review_incident',[created.incident_id,edited.version,'confirm',{},'Confirmed']);
    await asUser('','service_role');expect((await aiResult(job)).applied).toBe(true);
    await asUser(operator);expect(await incident(created.incident_id)).toMatchObject({severity:'S0',affected_people:9,title:'Human reviewed',verification_status:'confirmed'});
    expect((await db.query('SELECT id FROM ai_assessments')).rows).toHaveLength(1);
  });
  it('does not accept null versions or null claim generations as concurrency checks',async()=>{
    const created=await submit();await asUser(operator);
    await expect(rpc('review_incident',[created.incident_id,null,'confirm',{},'Checked'])).rejects.toThrow(/VERSION_CONFLICT/);
    await asUser('','service_role');const job=await rpc('claim_processing_job',['fixture']);
    expect((await rpc('finish_processing_job',[job.id,null,{},null])).applied).toBe(false);
  });
  it('refuses manual-only duplicate locations and records grounded links without summing people',async()=>{
    const first=await submit('Help without location',null),second=await submit('More help',null);
    await asUser(operator);
    for(const id of [first.incident_id,second.incident_id])await rpc('review_incident',[id,1,'edit',{reported_location:'Ward 4 school',affected_people:4},'Manual landmark']);
    await expect(rpc('link_duplicate',[first.incident_id,second.incident_id,2,'Compare originals'])).rejects.toThrow(/LOCATION_REQUIRED/);
    await asUser(owner);const known=await submit(),known2=await submit();
    await asUser(operator);
    for(const id of [known.incident_id,known2.incident_id])await rpc('review_incident',[id,1,'edit',{disaster_domain:'flood'},'Same disaster']);
    await rpc('link_duplicate',[known.incident_id,known2.incident_id,2,'Same source location']);
    expect((await db.query('SELECT id FROM duplicate_links')).rows).toHaveLength(1);
    expect((await incident(known2.incident_id)).affected_people).toBeNull();
  });
  it('moves linked needs onto the canonical incident without changing counts or severity',async()=>{
    const child=await submit(),canonical=await submit();await asUser(operator);
    const changed=await rpc('review_incident',[child.incident_id,1,'edit',{disaster_domain:'flood',affected_people:4,needs:[{domain:'medical',title:'Medical assistance',urgency:'U1'}]},'Reviewed child']);
    await rpc('review_incident',[canonical.incident_id,1,'edit',{disaster_domain:'flood',affected_people:6,severity:'S2'},'Reviewed canonical']);
    const need=(await db.query<any>('SELECT * FROM humanitarian_needs WHERE incident_id=$1',[child.incident_id])).rows[0];
    await rpc('link_duplicate',[child.incident_id,canonical.incident_id,changed.version,'Same incident; retain separate needs']);
    expect((await db.query<any>('SELECT * FROM humanitarian_needs WHERE id=$1',[need.id])).rows[0]).toMatchObject({incident_id:canonical.incident_id,status:'OPEN',version:need.version});
    expect(await incident(canonical.incident_id)).toMatchObject({affected_people:6,severity:'S2',status:'active',human_edited:true,queue_rank:1});
    expect((await incident(child.incident_id)).queue_rank).toBe(5);
    expect(await rpc('dashboard_stats')).toMatchObject({total:1,active:1,openNeeds:1});
    await asUser(owner);expect((await db.query<any>('SELECT incident_id FROM original_reports WHERE id=$1',[child.report_id])).rows[0].incident_id).toBe(child.incident_id);
  });
  it('refuses hidden child edits or reopen and synchronizes canonical decisions to linked child sources',async()=>{
    const child=await submit(),canonical=await submit();await asUser(operator);
    for(const id of [child.incident_id,canonical.incident_id])await rpc('review_incident',[id,1,'edit',{disaster_domain:'flood'},'Reviewed sources']);
    const linked=await rpc('link_duplicate',[child.incident_id,canonical.incident_id,2,'Same grounded incident']);
    await expect(rpc('review_incident',[child.incident_id,linked.version,'edit',{needs:[{domain:'medical',title:'Hidden request',urgency:'U1'}]},'New request'])).rejects.toThrow(/CANONICAL_LINK_CONFLICT/);
    await expect(rpc('review_incident',[child.incident_id,linked.version,'reopen',{},'Reopen child'])).rejects.toThrow(/CANONICAL_LINK_CONFLICT/);
    const current=await incident(canonical.incident_id);
    const withNeed=await rpc('review_incident',[canonical.incident_id,current.version,'edit',{needs:[{domain:'medical',title:'Visible request',urgency:'U1'}]},'New request']);
    await rpc('review_incident',[canonical.incident_id,withNeed.version,'confirm',{},'Confirmed']);
    const need=(await db.query<any>('SELECT * FROM humanitarian_needs WHERE incident_id=$1',[canonical.incident_id])).rows[0];
    await rpc('transition_need',[need.id,need.version,'RESOLVED','Assistance delivered']);
    expect(await incident(child.incident_id)).toMatchObject({status:'resolved',verification_status:'confirmed'});
    const resolved=await incident(canonical.incident_id);
    await rpc('review_incident',[canonical.incident_id,resolved.version,'reopen',{},'New information']);
    expect((await incident(child.incident_id)).status).toBe('active');
    const reopened=await incident(canonical.incident_id);
    await rpc('review_incident',[canonical.incident_id,reopened.version,'reject',{},'Conflicting original evidence']);
    expect(await incident(child.incident_id)).toMatchObject({status:'rejected',verification_status:'rejected'});
    await asUser(owner);expect((await incident(child.incident_id)).canonical_incident_id).toBe(canonical.incident_id);
    expect((await db.query<any>('SELECT incident_id FROM original_reports WHERE id=$1',[child.report_id])).rows[0].incident_id).toBe(child.incident_id);
    await asUser(operator);
    expect((await db.query<any>("SELECT actor_id FROM incident_audit_logs WHERE incident_id=$1 AND action IN ('need_status_changed','reopen','reject')",[canonical.incident_id])).rows.every(row=>row.actor_id===operator)).toBe(true);
  });
  it('denies broad shared towns and incompatible disaster domains for manual duplicate linking',async()=>{
    const town1=await submit('Kolkata help','Kolkata'),town2=await submit('Kolkata help','Kolkata');
    const specific1=await submit(),specific2=await submit();await asUser(operator);
    for(const id of [town1.incident_id,town2.incident_id,specific1.incident_id])await rpc('review_incident',[id,1,'edit',{disaster_domain:'flood'},'Review']);
    await rpc('review_incident',[specific2.incident_id,1,'edit',{disaster_domain:'fire'},'Different event']);
    await expect(rpc('link_duplicate',[town1.incident_id,town2.incident_id,2,'Shared town'])).rejects.toThrow(/LOCATION_NOT_SPECIFIC/);
    await expect(rpc('link_duplicate',[specific1.incident_id,specific2.incident_id,2,'Check event'])).rejects.toThrow(/DISASTER_CONFLICT/);
  });
  it('accepts a grounded reportedLocation evidence alias without requiring a manually supplied place',async()=>{
    const text=('Ward 4 school: '+('help '.repeat(500))).trim();
    const first=await submit(text,null),second=await submit(text,null);await asUser('','service_role');
    for(let index=0;index<2;index++)await aiResult(await rpc('claim_processing_job',['evidence']),{evidence:[{field:'reportedLocation',quote:text,source:'text',atSeconds:null}],needs:[]});
    await asUser(operator);
    await rpc('link_duplicate',[first.incident_id,second.incident_id,2,'Same grounded source place and disaster']);
    expect((await db.query('SELECT id FROM duplicate_links')).rows).toHaveLength(1);
  });
  it('requires human notes and all resolved needs before incident resolution, then reopens the needs',async()=>{
    const created=await submit();await asUser('','service_role');await aiResult(await rpc('claim_processing_job',['fixture']));
    await asUser(operator);
    const needs=(await db.query<any>('SELECT * FROM humanitarian_needs ORDER BY domain')).rows;
    await expect(rpc('transition_need',[needs[0].id,needs[0].version,'RESOLVED',''])).rejects.toThrow(/NOTES_REQUIRED/);
    await rpc('transition_need',[needs[0].id,needs[0].version,'RESOLVED','Delivered']);
    expect((await incident(created.incident_id)).status).toBe('active');
    const active=await incident(created.incident_id);
    await expect(rpc('review_incident',[created.incident_id,active.version,'resolve',{},'Finished'])).rejects.toThrow(/UNRESOLVED_NEEDS/);
    await rpc('transition_need',[needs[1].id,needs[1].version,'RESOLVED','People assisted']);
    const resolved=await incident(created.incident_id);expect(resolved.status).toBe('resolved');
    await rpc('review_incident',[created.incident_id,resolved.version,'reopen',{},'New evidence']);
    expect((await incident(created.incident_id)).status).toBe('active');
    expect((await db.query<any>('SELECT status FROM humanitarian_needs')).rows.every(row=>row.status==='OPEN')).toBe(true);
    expect((await db.query<any>('SELECT actor_id FROM resolution_records')).rows.every(row=>row.actor_id===operator)).toBe(true);
  });
  it('reopens the incident when a human adds a new unresolved need after resolution',async()=>{
    const created=await submit();await asUser('','service_role');await aiResult(await rpc('claim_processing_job',['fixture']));
    await asUser(operator);
    for(const need of (await db.query<any>('SELECT id,version FROM humanitarian_needs')).rows)await rpc('transition_need',[need.id,need.version,'RESOLVED','Completed']);
    const resolved=await incident(created.incident_id);
    await rpc('review_incident',[created.incident_id,resolved.version,'edit',{needs:[{domain:'medical',title:'New medical request',urgency:'U1'}]},'New request after closure']);
    expect((await incident(created.incident_id)).status).toBe('active');
  });
  it('excludes rejected incidents from active open-need counts',async()=>{
    const created=await submit();await asUser('','service_role');await aiResult(await rpc('claim_processing_job',['fixture']));
    await asUser(operator);const current=await incident(created.incident_id);await rpc('review_incident',[created.incident_id,current.version,'reject',{},'Operator rejected the report']);
    expect((await rpc('dashboard_stats')).openNeeds).toBe(0);
  });
  it('ranks unresolved need urgency independently from severity and lowers the queue after resolution',async()=>{
    const created=await submit();await asUser(operator);
    await rpc('review_incident',[created.incident_id,1,'edit',{severity:'S4',needs:[{domain:'medical',title:'Immediate assistance',urgency:'U0'},{domain:'food_water',title:'Later water delivery',urgency:'U3'}]},'Different need priorities']);
    expect(await incident(created.incident_id)).toMatchObject({severity:'S4',queue_rank:0});
    expect((await rpc('dashboard_stats')).critical).toBe(1);
    const urgent=(await db.query<any>("SELECT * FROM humanitarian_needs WHERE urgency='U0'")).rows[0];
    await rpc('transition_need',[urgent.id,urgent.version,'RESOLVED','Immediate assistance completed']);
    expect(await incident(created.incident_id)).toMatchObject({severity:'S4',queue_rank:3,status:'active'});
    expect((await db.query<any>("SELECT status FROM humanitarian_needs WHERE urgency='U3'")).rows[0].status).toBe('OPEN');
    expect((await rpc('dashboard_stats')).critical).toBe(0);
  });
  it('recalculates queue rank after AI-owned needs are replaced on a new claim',async()=>{
    const created=await submit();await asUser('','service_role');
    await aiResult(await rpc('claim_processing_job',['first']),{severity:'S4',needs:[{domain:'medical',title:'Urgent assistance',urgency:'U0'}]});
    await asUser(owner);expect((await incident(created.incident_id)).queue_rank).toBe(0);await rpc('retry_report',[created.report_id]);
    await asUser('','service_role');await aiResult(await rpc('claim_processing_job',['second']),{severity:'S4',needs:[{domain:'food_water',title:'Water delivery',urgency:'U3'}]});
    await asUser(owner);expect(await incident(created.incident_id)).toMatchObject({severity:'S4',queue_rank:3});
  });
  it('fences superseded claims and leaves failures available for manual review',async()=>{
    const created=await submit();await asUser('','service_role');const stale=await rpc('claim_processing_job',['old']);
    await db.query("UPDATE processing_jobs SET lease_until=now()-interval '1 second' WHERE id=$1",[stale.id]);
    const current=await rpc('claim_processing_job',['new']);
    expect((await aiResult(stale)).applied).toBe(false);
    expect((await rpc('finish_processing_job',[current.id,current.attempts,null,'Provider unavailable'])).applied).toBe(true);
    await asUser(owner);
    expect((await db.query<any>('SELECT processing_status,error FROM original_reports WHERE id=$1',[created.report_id])).rows[0]).toMatchObject({processing_status:'failed',error:'Provider unavailable'});
    await rpc('retry_report',[created.report_id]);
    await asUser('','service_role');const retried=await rpc('claim_processing_job',['retry']);
    expect(retried.attempts).toBeGreaterThan(current.attempts);expect(retried.retry_count).toBe(1);
  });
  it('does not renew or commit an expired lease before its replacement has claimed it',async()=>{
    await submit();await asUser('','service_role');const job=await rpc('claim_processing_job',['expired']);
    await db.query("UPDATE processing_jobs SET lease_until=now()-interval '1 second' WHERE id=$1",[job.id]);
    expect(await rpc('heartbeat_processing_job',[job.id,job.attempts,'expired'])).toBe(false);
    expect((await aiResult(job)).applied).toBe(false);
  });
  it('durably bounds transient retries and preserves a processed attachment across attempts',async()=>{
    const created=await submit();const media=await rpc('register_media',[created.report_id,'image','photo.png','image/png',100]);
    await db.query("INSERT INTO storage.objects(bucket_id,name,owner,metadata) VALUES('incident-media-raw',$1,$2,'{\"size\":100,\"mimetype\":\"image/png\"}')",[media.storage_path,owner]);await rpc('finalize_media',[media.id]);
    await asUser('','service_role');let job=await rpc('claim_processing_job',['retry']);
    const path=owner+'/'+created.report_id+'/'+media.id+'/normalized.png';
    await rpc('update_processed_media',[job.id,job.attempts,media.id,path,'image/png',80,null,null,null]);
    await rpc('update_processed_media',[job.id,job.attempts,media.id,null,'image/png',100,null,null,'Transcription temporarily unavailable']);
    expect((await db.query<any>('SELECT status,processed_path,bytes FROM media_assets WHERE id=$1',[media.id])).rows[0]).toMatchObject({status:'ready',processed_path:path,bytes:80});
    for(let attempt=1;attempt<=3;attempt++){
      const response=await rpc('retry_processing_job',[job.id,job.attempts,'Transient upstream error',1]);
      expect(response).toMatchObject({applied:true,retry:attempt<3});
      if(attempt<3){await db.query("UPDATE processing_jobs SET available_at=now()-interval '1 second' WHERE id=$1",[job.id]);job=await rpc('claim_processing_job',['retry']);expect(job.media[0]).toMatchObject({status:'ready',processed_path:path});}
    }
    expect((await db.query<any>('SELECT processing_status FROM original_reports WHERE id=$1',[created.report_id])).rows[0].processing_status).toBe('failed');
  });
  it('holds attached media until actual upload, fences text claims, and protects private object reads',async()=>{
    const created=await submit();await asUser('','service_role');const old=await rpc('claim_processing_job',['text']);
    await asUser(owner);const media=await rpc('register_media',[created.report_id,'video','clip.mp4','video/mp4',100]);
    await expect(rpc('finalize_media',[media.id])).rejects.toThrow(/MEDIA_NOT_UPLOADED/);
    await asUser('','service_role');expect(await rpc('claim_processing_job',['waiting'])).toBeNull();expect((await aiResult(old)).applied).toBe(false);
    await asUser(owner);
    await db.query("INSERT INTO storage.objects(bucket_id,name,owner,metadata) VALUES('incident-media-raw',$1,$2,'{\"size\":100,\"mimetype\":\"video/mp4\"}')",[media.storage_path,owner]);
    await rpc('finalize_media',[media.id]);
    expect((await db.query('SELECT id FROM storage.objects')).rows).toHaveLength(1);
    await asUser(other);expect((await db.query('SELECT id FROM storage.objects')).rows).toEqual([]);
    await expect(rpc('finalize_media',[media.id])).rejects.toThrow(/FORBIDDEN/);
    await asUser('','service_role');const job=await rpc('claim_processing_job',['video']);expect(job.media[0]).toMatchObject({id:media.id,storage_path:media.storage_path,processed_path:null,kind:'video'});
  });
  it('enforces an atomic intake limit and reserves the configured service-only AI budget',async()=>{
    await db.exec('BEGIN');
    try{for(let index=0;index<20;index++)await submit('Synthetic '+index);await expect(submit('One too many')).rejects.toThrow(/RATE_LIMIT/);}
    finally{await db.exec('ROLLBACK');}
    await expect(rpc('reserve_ai_call',[1])).rejects.toThrow(/permission denied/);
    await asUser('','service_role');expect(await rpc('reserve_ai_call',[1])).toBe(1);await expect(rpc('reserve_ai_call',[1])).rejects.toThrow(/AI_BUDGET_LIMIT/);
  });
  it('accepts an operator batch of one hundred reports and replays it without new reports, jobs or rate usage',async()=>{
    const batch=Array.from({length:100},(_,index)=>({index,text:'Synthetic bulk report '+index,idempotency_key:crypto.randomUUID()}));
    await expect(rpc('submit_reports',[batch])).rejects.toThrow(/FORBIDDEN/);
    await asUser(operator);const created=await rpc('submit_reports',[batch]);
    expect(created.accepted).toHaveLength(100);expect(created.errors).toEqual([]);
    expect(await rpc('submit_reports',[batch])).toEqual(created);
    expect((await db.query<any>('SELECT count(*)::integer AS count FROM original_reports')).rows[0].count).toBe(100);
    await asUser('','service_role');
    expect((await db.query<any>('SELECT count(*)::integer AS count FROM processing_jobs')).rows[0].count).toBe(100);
    expect((await db.query<any>('SELECT sum(count)::integer AS count FROM rate_limits WHERE user_id=$1',[operator])).rows[0].count).toBe(100);
  });
  it('keeps valid bulk entries when individual items fail and returns only generic indexed errors',async()=>{
    await asUser(operator);
    const batch=[{index:0,text:'First valid source',idempotency_key:crypto.randomUUID()},{index:1,text:123,idempotency_key:crypto.randomUUID()},{index:2,text:'private@example.test '+('x'.repeat(12000)),idempotency_key:crypto.randomUUID()},{index:3,text:'Invalid UUID',idempotency_key:'9876543210'},{index:4,text:'Last valid source',idempotency_key:crypto.randomUUID()}];
    const result=await rpc('submit_reports',[batch]);
    expect(result.accepted).toHaveLength(2);expect(result.errors.map((error:any)=>error.index)).toEqual([1,2,3]);
    expect(JSON.stringify(result.errors)).not.toMatch(/private@example|9876543210|SQL|uuid|constraint/i);
    expect((await db.query<any>('SELECT original_text FROM original_reports ORDER BY original_text')).rows).toEqual([{original_text:'First valid source'},{original_text:'Last valid source'}]);
    await expect(rpc('submit_reports',[Array.from({length:101},(_,index)=>({index,text:'Overflow',idempotency_key:crypto.randomUUID()}))])).rejects.toThrow(/INVALID_BATCH/);
  });
  it('limits operator intake to one thousand per minute while retaining the field viewer allowance',async()=>{
    await asUser('','service_role');await db.exec('BEGIN');
    try{
      await db.query("INSERT INTO rate_limits(user_id,window_start,count) VALUES($1,date_trunc('minute',now()),999)",[operator]);
      await asUser(operator);await submit('Thousandth report');await expect(submit('Over the operator limit')).rejects.toThrow(/RATE_LIMIT/);
    }finally{await db.exec('ROLLBACK');}
  });
  it('adds the four scoped tables to an existing Realtime publication and safely handles repeat or absent publication',async()=>{
    await db.exec('RESET ROLE');
    const published=await db.query<any>("SELECT tablename FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' ORDER BY tablename");
    expect(published.rows.map(row=>row.tablename)).toEqual(['humanitarian_needs','incidents','media_assets','original_reports']);
    const migration=await readFile(resolve('supabase/migrations/202612070002_realtime.sql'),'utf8');
    await db.exec(migration);
    expect((await db.query("SELECT tablename FROM pg_publication_tables WHERE pubname='supabase_realtime'")).rows).toHaveLength(4);
    await db.exec('DROP PUBLICATION supabase_realtime');await db.exec(migration);
    expect((await db.query("SELECT pubname FROM pg_publication WHERE pubname='supabase_realtime'")).rows).toHaveLength(0);
  });
  it('bounds active attachments and allows cancellation to unblock an abandoned upload',async()=>{
    const created=await submit();const media=[];
    for(let index=0;index<4;index++)media.push(await rpc('register_media',[created.report_id,'image','image.png','image/png',100]));
    await expect(rpc('register_media',[created.report_id,'image','fifth.png','image/png',100])).rejects.toThrow(/MEDIA_LIMIT/);
    for(const asset of media)await rpc('cancel_media',[asset.id]);
    expect((await db.query<any>('SELECT status,error FROM media_assets')).rows.every(row=>row.status==='rejected'&&row.error==='Upload cancelled')).toBe(true);
    await asUser('','service_role');expect((await rpc('claim_processing_job',['cancelled'])).report_id).toBe(created.report_id);
  });
  it('heartbeats only matching workers and fences processed media updates and private processed reads',async()=>{
    const created=await submit();const media=await rpc('register_media',[created.report_id,'image','photo.png','image/png',100]);
    await db.query("INSERT INTO storage.objects(bucket_id,name,owner,metadata) VALUES('incident-media-raw',$1,$2,'{\"size\":100,\"mimetype\":\"image/png\"}')",[media.storage_path,owner]);await rpc('finalize_media',[media.id]);
    await expect(rpc('claim_processing_job',['forbidden'])).rejects.toThrow(/permission denied/);
    await asUser('','service_role');const stale=await rpc('claim_processing_job',['worker-a']);
    expect(await rpc('heartbeat_processing_job',[stale.id,stale.attempts,'wrong-worker'])).toBe(false);
    expect(await rpc('heartbeat_processing_job',[stale.id,stale.attempts,'worker-a'])).toBe(true);
    await db.query("UPDATE processing_jobs SET lease_until=now()-interval '1 second' WHERE id=$1",[stale.id]);const current=await rpc('claim_processing_job',['worker-b']);
    const path=owner+'/'+created.report_id+'/'+media.id+'/normalized.png';
    expect(await rpc('update_processed_media',[stale.id,stale.attempts,media.id,path,'image/png',80,null,null,null])).toBe(false);
    expect(await rpc('update_processed_media',[current.id,null,media.id,path,'image/png',80,null,null,null])).toBe(false);
    expect(await rpc('update_processed_media',[current.id,current.attempts,media.id,path,'image/png',80,null,null,null])).toBe(true);
    await db.query("INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('incident-media-processed',$1,'{\"size\":80}')",[path]);
    await asUser(owner);expect((await db.query('SELECT id FROM storage.objects')).rows).toHaveLength(2);
    await asUser(other);expect((await db.query('SELECT id FROM storage.objects')).rows).toEqual([]);
  });
  it('keeps original source immutable even to worker code and ignores AI resolution directives',async()=>{
    const created=await submit();await asUser('','service_role');
    await expect(db.query("UPDATE original_reports SET original_text='AI replacement' WHERE id=$1",[created.report_id])).rejects.toThrow(/IMMUTABLE_SOURCE/);
    await aiResult(await rpc('claim_processing_job',['fixture']),{status:'resolved',verification_status:'confirmed',needs:[{domain:'rescue_evacuation',title:'Rescue',status:'RESOLVED',urgency:'U1'}]});
    await asUser(operator);expect(await incident(created.incident_id)).toMatchObject({status:'active',verification_status:'needs_verification'});
    expect((await db.query<any>('SELECT status FROM humanitarian_needs')).rows[0].status).toBe('OPEN');
  });
  it('returns aggregate counts for all RLS-visible incidents rather than a page limit',async()=>{
    await submit();await asUser(other);await submit();await asUser(owner);expect((await rpc('dashboard_stats')).total).toBe(1);
    await asUser(operator);expect((await rpc('dashboard_stats')).total).toBe(2);
    expect((await rpc('dashboard_stats')).awaitingVerification).toBe(2);
    expect(await rpc('dashboard_stats')).toMatchObject({unassessed:2,totalReported:2});
  });
});
