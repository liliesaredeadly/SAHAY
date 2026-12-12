import {afterAll,beforeAll,beforeEach,expect,it} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';

let db:PGlite;
const [owner,staff,admin,viewer]=Array.from({length:4},()=>crypto.randomUUID());
async function as(id:string,role='authenticated') {
  await db.exec('RESET ROLE');await db.query("SELECT set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role',$2,false)",[id,role]);await db.exec('SET ROLE '+role);
}
async function rpc(name:string,args:unknown[]=[]){return (await db.query<{value:any}>(`SELECT public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) AS value`,args)).rows[0].value;}
async function source(){await as(owner);return rpc('submit_report',['Synthetic source. Name: Asha; call 9876543210','Original private location','web',crypto.randomUUID()]);}
async function stateEvents(id:string){return (await db.query<any>("SELECT actor_id,actor_role,action,notes,detail,created_at FROM incident_audit_logs WHERE incident_id=$1 AND action IN ('incident_state_changed','need_state_changed') ORDER BY created_at,id",[id])).rows;}
async function incident(id:string){return (await db.query<any>('SELECT * FROM incidents WHERE id=$1',[id])).rows[0];}
beforeAll(async()=>{
  db=new PGlite();await db.exec(await readFile('tests/fixtures/supabase-bootstrap.sql','utf8'));
  for(const file of (await readdir('supabase/migrations')).filter(f=>f.endsWith('.sql')).sort())await db.exec(await readFile(join('supabase/migrations',file),'utf8'));
},60_000);
beforeEach(async()=>{
  await db.exec('RESET ROLE');await db.exec('TRUNCATE auth.users CASCADE');
  for(const id of [owner,staff,admin,viewer])await db.query('INSERT INTO auth.users(id) VALUES($1)',[id]);
  await db.query("UPDATE profiles SET role='operator' WHERE id=$1",[staff]);await db.query("UPDATE profiles SET role='administrator' WHERE id=$1",[admin]);await db.query("UPDATE profiles SET role='field_viewer' WHERE id=$1",[viewer]);
});
afterAll(async()=>{await db?.close();});

it('records trusted before/after incident priority and verification states without copying private source strings or GPS',async()=>{
  const row=await source();await as(staff);const started=Date.now();
  const edited=await rpc('review_incident',[row.incident_id,1,'edit',{
    severity:'S0',affected_people:7,disaster_domain:'flood',title:'Private title marker',reported_location:'Secret bridge marker',
    injuries:'Private injury marker',explanation:'Private explanation marker',actor_id:owner,actor_role:'administrator',
  },'Synthetic human correction']);
  await rpc('review_incident',[row.incident_id,edited.version,'confirm',{},'Synthetic human verification']);
  const events=await stateEvents(row.incident_id),priority=events.find(e=>e.detail.changed_fields.includes('severity'));
  expect(priority).toBeDefined();
  expect(priority.detail).toMatchObject({previous_status:'active',status:'active',previous_verification_status:'needs_verification',verification_status:'needs_verification',previous_severity:null,severity:'S0',previous_affected_people:null,affected_people:7,previous_version:1,version:1});
  expect(priority.detail.changed_fields).toEqual(expect.arrayContaining(['title','reported_location','injuries','explanation','disaster_domain','severity','affected_people']));
  expect(events.find(e=>e.detail.verification_status==='confirmed')?.detail).toMatchObject({previous_verification_status:'needs_verification',previous_version:2,version:2});
  for(const event of events){expect(event).toMatchObject({actor_id:staff,actor_role:'operator',notes:null});expect(Date.parse(event.created_at)).toBeGreaterThanOrEqual(started-1000);}
  expect(JSON.stringify(events)).not.toMatch(/Private title marker|Secret bridge marker|Private injury marker|Private explanation marker|9876543210|"latitude"|"longitude"|"title":|"reported_location":|"injuries":|"explanation":/);
  const base=(await db.query<any>("SELECT action,notes,detail FROM incident_audit_logs WHERE incident_id=$1 AND action='edit'",[row.incident_id])).rows[0];
  expect(base).toMatchObject({notes:'Synthetic human correction',detail:{version:edited.version}});
});

it('records administrator status changes with the authenticated administrator identity',async()=>{
  const row=await source();await as(admin);await rpc('review_incident',[row.incident_id,1,'reject',{},'Synthetic rejection']);
  const event=(await stateEvents(row.incident_id))[0];
  expect(event).toMatchObject({actor_id:admin,actor_role:'administrator',action:'incident_state_changed',detail:{previous_status:'active',status:'rejected',previous_verification_status:'needs_verification',verification_status:'rejected'}});
});

it('records each need status and urgency change with its own before/after versions',async()=>{
  const row=await source();await as(staff);
  const edited=await rpc('review_incident',[row.incident_id,1,'edit',{severity:'S1',needs:[{domain:'medical',title:'Synthetic need','urgency':'U0'}]},'Synthetic need review']);
  const need=(await db.query<any>('SELECT * FROM humanitarian_needs WHERE incident_id=$1',[row.incident_id])).rows[0];
  await rpc('transition_need',[need.id,need.version,'IN_PROGRESS','Synthetic progress']);
  const current=await incident(row.incident_id);
  await rpc('review_incident',[row.incident_id,current.version,'edit',{needs:[{id:need.id,urgency:'U2',title:'Private need title marker',explanation:'Private need explanation marker'}]},'Synthetic urgency correction']);
  const events=(await stateEvents(row.incident_id)).filter(e=>e.action==='need_state_changed');
  expect(edited.version).toBeGreaterThan(1);
  expect(events.find(e=>e.detail.previous_status==='OPEN')?.detail).toMatchObject({need_id:need.id,need_domain:'medical',previous_status:'OPEN',status:'IN_PROGRESS',previous_urgency:'U0',urgency:'U0',previous_version:1,version:2,changed_fields:['status']});
  expect(events.find(e=>e.detail.urgency==='U2')?.detail).toMatchObject({need_id:need.id,need_domain:'medical',previous_status:'IN_PROGRESS',status:'IN_PROGRESS',previous_urgency:'U0',urgency:'U2',previous_version:2,version:3});
  expect(JSON.stringify(events)).not.toMatch(/Private need title marker|Private need explanation marker/);
});

it('does not label service writes as staff even with a nonempty staff subject',async()=>{
  const row=await source();await as(staff);await rpc('review_incident',[row.incident_id,1,'edit',{needs:[{domain:'medical',title:'Synthetic need',urgency:'U1'}]},'Synthetic review']);
  const before=await stateEvents(row.incident_id);
  await as(staff,'service_role');
  await db.query("UPDATE incidents SET severity='S4',affected_people=2 WHERE id=$1",[row.incident_id]);
  await db.query("UPDATE humanitarian_needs SET urgency='U4' WHERE incident_id=$1",[row.incident_id]);
  await as(staff);expect(await stateEvents(row.incident_id)).toEqual(before);
});

it('ignores version-only updates and preserves human changes when a previously claimed AI job finishes',async()=>{
  const row=await source();await as('','service_role');const job=await rpc('claim_processing_job',['synthetic-pending-ai']);
  await as(staff);const edited=await rpc('review_incident',[row.incident_id,1,'edit',{severity:'S0',affected_people:9,needs:[{domain:'medical',title:'Human need',urgency:'U0'}]},'Synthetic operator correction']);
  await rpc('review_incident',[row.incident_id,edited.version,'confirm',{},'Synthetic source verification']);
  const before=await stateEvents(row.incident_id);expect(before.length).toBeGreaterThan(0);
  await db.exec('RESET ROLE');await db.query('UPDATE incidents SET version=version+1 WHERE id=$1',[row.incident_id]);await db.query('UPDATE humanitarian_needs SET version=version+1 WHERE incident_id=$1',[row.incident_id]);
  await as(staff);expect(await stateEvents(row.incident_id)).toEqual(before);
  await as('','service_role');expect(await rpc('finish_processing_job',[job.id,job.attempts,{severity:'S4',affected_people:1,title:'Machine replacement',needs:[],evidence:[],suggestions:[],language:['en']},null])).toMatchObject({applied:true});
  await as(staff);expect(await incident(row.incident_id)).toMatchObject({severity:'S0',affected_people:9,verification_status:'confirmed'});expect(await stateEvents(row.incident_id)).toEqual(before);
  expect((await db.query<any>('SELECT urgency FROM humanitarian_needs WHERE incident_id=$1',[row.incident_id])).rows).toEqual([{urgency:'U0'}]);
});

it('denies citizen and field-viewer writes and direct audit insertion',async()=>{
  const row=await source();
  await expect(db.query("UPDATE incidents SET severity='S0' WHERE id=$1",[row.incident_id])).rejects.toThrow(/permission denied/);
  await expect(db.query("INSERT INTO incident_audit_logs(incident_id,actor_id,actor_role,action) VALUES($1,$2,'operator','incident_state_changed')",[row.incident_id,owner])).rejects.toThrow(/permission denied/);
  await as(viewer);await expect(rpc('review_incident',[row.incident_id,1,'confirm',{},'Forged review'])).rejects.toThrow(/FORBIDDEN/);
  await as(staff);expect(await stateEvents(row.incident_id)).toEqual([]);
});

it('rolls back snapshot events together with a failed human review',async()=>{
  const row=await source();await as(staff);
  await expect(rpc('review_incident',[row.incident_id,1,'edit',{severity:'S0',affected_people:4,needs:[{id:crypto.randomUUID(),domain:'medical',title:'Missing synthetic need',urgency:'U0'}]},'Synthetic invalid linked need'])).rejects.toThrow(/NEED_NOT_FOUND/);
  expect(await incident(row.incident_id)).toMatchObject({severity:null,affected_people:null,version:1});
  expect(await stateEvents(row.incident_id)).toEqual([]);
});

it('keeps numeric-looking technical need UUIDs intact in the trusted snapshot',async()=>{
  const row=await source(),need='11111111-1111-4111-8111-111111111111';await db.exec('RESET ROLE');
  await db.query("INSERT INTO humanitarian_needs(id,incident_id,domain,title,urgency) VALUES($1,$2,'medical','Synthetic numeric identity','U1')",[need,row.incident_id]);
  await as(staff);await rpc('transition_need',[need,1,'ACKNOWLEDGED','Synthetic acknowledgement']);
  expect((await stateEvents(row.incident_id)).find(e=>e.action==='need_state_changed')?.detail.need_id).toBe(need);
});
