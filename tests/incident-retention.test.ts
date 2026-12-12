import {afterAll,beforeAll,expect,it} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';

let db:PGlite;
async function identity(id:string,role='authenticated') {
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role',$2,false)",[id,role]);
  await db.exec('SET ROLE '+role);
}
async function account(role='citizen',metadata:Record<string,unknown>={}) {
  const id=crypto.randomUUID();await db.exec('RESET ROLE');
  await db.query('INSERT INTO auth.users(id,raw_user_meta_data) VALUES($1,$2)',[id,metadata]);
  await db.query('UPDATE profiles SET role=$1 WHERE id=$2',[role,id]);
  return id;
}
async function rpc(name:string,args:unknown[]) {
  return (await db.query<{value:any}>(`SELECT ${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) AS value`,args)).rows[0].value;
}
async function submit(owner:string) {
  await identity(owner);
  return rpc('submit_report',['Synthetic retention fixture '+crypto.randomUUID(),null,'web',crypto.randomUUID()]);
}
async function snapshot(incident:string) {
  await db.exec('RESET ROLE');
  const tables=['incidents','original_reports','humanitarian_needs','processing_jobs','incident_audit_logs','verification_records','resolution_records','private_report_sources'];
  const result:Record<string,unknown>={};
  for(const table of tables){
    const predicate=table==='incidents'?'id=$1':table==='processing_jobs'||table==='private_report_sources'?'report_id IN (SELECT id FROM original_reports WHERE incident_id=$1)':'incident_id=$1';
    result[table]=(await db.query(`SELECT * FROM ${table} WHERE ${predicate} ORDER BY 1`,[incident])).rows;
  }
  return result;
}
beforeAll(async()=>{
  db=new PGlite();await db.exec(await readFile('tests/fixtures/supabase-bootstrap.sql','utf8'));
  for(const file of (await readdir('supabase/migrations')).filter(f=>f.endsWith('.sql')).sort())await db.exec(await readFile(join('supabase/migrations',file),'utf8'));
},60_000);
afterAll(async()=>{await db?.close();});

it('blocks an Auth account cascade from erasing historical active reports regardless of account metadata',async()=>{
  const owner=await account('citizen',{qa:true,synthetic:true,retention_bypass:true});
  const source=await submit(owner);await db.exec('RESET ROLE');
  // Historical reports predate private originals and have no restrictive owner FK.
  await db.query('DELETE FROM private_report_sources WHERE report_id=$1',[source.report_id]);
  const before=await snapshot(source.incident_id);
  await expect(db.query('DELETE FROM auth.users WHERE id=$1',[owner])).rejects.toThrow(/RETENTION_REVIEW_REQUIRED/);
  expect(await snapshot(source.incident_id)).toEqual(before);
  expect((await db.query('SELECT id FROM auth.users WHERE id=$1',[owner])).rows).toEqual([{id:owner}]);
  await expect(db.query('DELETE FROM profiles WHERE id=$1',[owner])).rejects.toThrow(/RETENTION_REVIEW_REQUIRED/);
});

it('preserves resolved incidents, immutable originals and their human resolution history on account deletion',async()=>{
  const owner=await account(),operator=await account('operator'),source=await submit(owner);
  await db.exec('RESET ROLE');
  const need=(await db.query<{id:string}>("INSERT INTO humanitarian_needs(incident_id,domain,title,urgency) VALUES($1,'medical','Synthetic resolved need','U1') RETURNING id",[source.incident_id])).rows[0];
  await identity(operator);await rpc('review_incident',[source.incident_id,1,'confirm',{},'Synthetic operator verification']);
  await rpc('transition_need',[need.id,1,'RESOLVED','Synthetic field confirmation']);
  const before=await snapshot(source.incident_id);
  expect((before.incidents as Array<{status:string}>)[0].status).toBe('resolved');
  await expect(db.query('DELETE FROM auth.users WHERE id=$1',[owner])).rejects.toThrow(/RETENTION_REVIEW_REQUIRED/);
  expect(await snapshot(source.incident_id)).toEqual(before);
});

it('protects a review-only operator identity instead of nulling its audit and verification attribution',async()=>{
  const owner=await account(),operator=await account('operator'),source=await submit(owner);
  await identity(operator);await rpc('review_incident',[source.incident_id,1,'confirm',{},'Synthetic independent review']);
  const before=await snapshot(source.incident_id);
  await db.query("UPDATE profiles SET role='citizen' WHERE id=$1",[operator]);
  expect((await db.query('SELECT id FROM incidents WHERE created_by=$1',[operator])).rows).toEqual([]);
  await expect(db.query('DELETE FROM auth.users WHERE id=$1',[operator])).rejects.toThrow(/RETENTION_REVIEW_REQUIRED/);
  expect(await snapshot(source.incident_id)).toEqual(before);
  expect((await db.query('SELECT id FROM profiles WHERE id=$1',[operator])).rows).toEqual([{id:operator}]);
});

it('retains a staff audit identity after demotion even without reports or verification rows',async()=>{
  const staff=await account('operator');await db.exec('RESET ROLE');
  const event=(await db.query<{id:string}>("INSERT INTO incident_audit_logs(actor_id,actor_role,action) VALUES($1,'operator','synthetic_manual_decision') RETURNING id",[staff])).rows[0];
  await db.query("UPDATE profiles SET role='citizen' WHERE id=$1",[staff]);
  await expect(db.query('DELETE FROM auth.users WHERE id=$1',[staff])).rejects.toThrow(/RETENTION_REVIEW_REQUIRED/);
  expect((await db.query('SELECT actor_id FROM incident_audit_logs WHERE id=$1',[event.id])).rows).toEqual([{actor_id:staff}]);
});

it.each(['verification_records','resolution_records','duplicate_links'] as const)('preserves independent %s actor attribution',async(table)=>{
  const owner=await account(),staff=await account('operator'),source=await submit(owner);await db.exec('RESET ROLE');
  if(table==='verification_records')await db.query("INSERT INTO verification_records(incident_id,actor_id,verification_status,location_verified) VALUES($1,$2,'needs_verification',false)",[source.incident_id,staff]);
  if(table==='resolution_records')await db.query("INSERT INTO resolution_records(incident_id,actor_id,action,notes) VALUES($1,$2,'incident_resolved','Synthetic retained history')",[source.incident_id,staff]);
  if(table==='duplicate_links'){
    const second=await submit(owner);await db.exec('RESET ROLE');
    await db.query("INSERT INTO duplicate_links(incident_id,canonical_id,actor_id,notes) VALUES($1,$2,$3,'Synthetic retained duplicate decision')",[second.incident_id,source.incident_id,staff]);
  }
  await expect(db.query('DELETE FROM auth.users WHERE id=$1',[staff])).rejects.toThrow(/RETENTION_REVIEW_REQUIRED/);
  expect((await db.query(`SELECT actor_id FROM ${table} WHERE actor_id=$1`,[staff])).rows).toEqual([{actor_id:staff}]);
});

it('allows a report-free citizen responder to be removed and redacts their assignment and GPS',async()=>{
  const owner=await account(),staff=await account('operator'),team=await account(),source=await submit(owner);
  await db.exec('RESET ROLE');await db.query('UPDATE auth.users SET email=$1,email_confirmed_at=now() WHERE id=$2',[team+'@example.test',team]);
  await identity(staff);
  const assigned=await rpc('change_rescue_assignment',[source.report_id,0,'assign',team+'@example.test','Synthetic retained-record team',true]);
  await identity(team);const now=new Date().toISOString();
  const tracking=await rpc('change_rescue_location',[source.report_id,assigned.assignmentRevision,crypto.randomUUID(),assigned.sessionVersion,'start',now,now,1,2,3]);
  expect(tracking.teamPoint).toMatchObject({latitude:1,longitude:2});
  await db.exec('RESET ROLE');
  await db.query("INSERT INTO incident_audit_logs(incident_id,actor_id,actor_role,action) VALUES($1,$2,'citizen','rescue_location_started')",[source.incident_id,team]);
  await db.query('DELETE FROM auth.users WHERE id=$1',[team]);
  await identity(owner);expect(await rpc('read_rescue_tracking',[source.report_id])).toMatchObject({assignment:null,teamPoint:null});
});

it('allows an empty account to be deleted without an exception or privileged bypass',async()=>{
  const empty=await account();await db.exec('RESET ROLE');
  await db.query('DELETE FROM auth.users WHERE id=$1',[empty]);
  expect((await db.query('SELECT id FROM auth.users WHERE id=$1',[empty])).rows).toEqual([]);
  expect((await db.query('SELECT id FROM profiles WHERE id=$1',[empty])).rows).toEqual([]);
});

it('allows explicit administrator deletion of an exact synthetic incident followed by deletion of its now-empty account',async()=>{
  const fixture=await account(),source=await submit(fixture);await db.exec('RESET ROLE');
  const exact=(await db.query('SELECT id,created_by FROM incidents WHERE id=$1 AND created_by=$2',[source.incident_id,fixture])).rows;
  expect(exact).toEqual([{id:source.incident_id,created_by:fixture}]);
  const removed=await db.query('DELETE FROM incidents WHERE id=$1 AND created_by=$2 RETURNING id',[source.incident_id,fixture]);
  expect(removed.rows).toEqual([{id:source.incident_id}]);
  await db.query('DELETE FROM auth.users WHERE id=$1',[fixture]);
  expect((await db.query('SELECT id FROM profiles WHERE id=$1',[fixture])).rows).toEqual([]);
  expect((await db.query('SELECT id FROM original_reports WHERE id=$1',[source.report_id])).rows).toEqual([]);
});
