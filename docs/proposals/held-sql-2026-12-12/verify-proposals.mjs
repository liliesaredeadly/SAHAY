// Isolated, in-memory synthetic verification. No URL, credentials, network,
// persistent database directory, or hosted SQL tool is accepted by this script.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {PGlite} from '@electric-sql/pglite';

const root=fileURLToPath(new URL('../../../',import.meta.url));
const directory=fileURLToPath(new URL('./',import.meta.url));
const held={
  '20261212071922_review_queue_reliability.sql':'74080d27bbfbe4251356df9d61780a75c4163f2522bd980762bf8160446df5c3',
  '20261212081809_protect_incident_retention.sql':'b6c74942326e4377913681db1a64555ab7c9e32cf060d41da784e4f403ef4e46',
};
const canonical={
  '20261212121720_approved_protect_incident_retention.sql':'02_protect_incident_retention.sql',
  '20261212121735_approved_review_queue_reliability.sql':'01_review_queue_reliability.sql',
  '20261212121752_approved_staff_state_audit.sql':'03_staff_state_audit.sql',
};
const proposalHashes={
  '01_review_queue_reliability.sql':'0aae282aea61fea5a67c50c936b7857c7409e7fe303f91267ca7a8482b7a5914',
  '02_protect_incident_retention.sql':'5b566c17f334565379d5dde1c2d2d3298c7ff1159116b2640147ea4deb9569a9',
  '03_staff_state_audit.sql':'a53384473ebbad962c238a21b4436576f32e3986b76b9ea983ba7a801c137cd4',
  '04_review_audit_indexes.sql':'28732813564a4751b7264847edd7f16077a8d2bea54aa16e017c923592867cf2',
};
const files=['01_review_queue_reliability.sql','02_protect_incident_retention.sql','03_staff_state_audit.sql','04_review_audit_indexes.sql'];
const contents=Object.fromEntries(await Promise.all(files.map(async name=>[name,await readFile(join(directory,name),'utf8')])));
const sha=value=>createHash('sha256').update(value).digest('hex');
let passed=0;
async function check(name,run){await run();passed++;console.log(JSON.stringify({kind:'sql_proposal_check',name,passed:true}));}
async function originalHashes(){for(const [name,expected] of Object.entries(held))assert.equal(sha(await readFile(join(directory,'originals',name))),expected,'Archived held original changed: '+name);}
async function sourceIdentities(){
  await originalHashes();
  const active=await readdir(join(root,'supabase/migrations'));
  for(const name of Object.keys(held))assert.ok(!active.includes(name),'Archived original must not remain active: '+name);
  for(const [name,expected] of Object.entries(proposalHashes))assert.equal(sha(contents[name]),expected,'Frozen proposal changed: '+name);
  for(const [name,proposal] of Object.entries(canonical)){
    const bytes=await readFile(join(root,'supabase/migrations',name));
    assert.equal(sha(bytes),proposalHashes[proposal],'Canonical migration differs from approved proposal: '+name);
    assert.deepEqual(bytes,await readFile(join(directory,proposal)),'Canonical/proposal byte mismatch: '+name);
  }
}
const db=new PGlite();
const people={owner:randomUUID(),operator:randomUUID(),administrator:randomUUID(),field_viewer:randomUUID(),historical:randomUUID(),staffOnly:randomUUID()};
async function superuser(){await db.exec('RESET ROLE');await db.query("SELECT set_config('request.jwt.claim.sub','',false),set_config('request.jwt.claim.role','',false)");}
async function as(id,role='authenticated'){await superuser();await db.query("SELECT set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role',$2,false)",[id,role]);await db.exec('SET ROLE '+role);}
async function rpc(name,args=[]){return (await db.query('SELECT public.'+name+'('+args.map((_,index)=>'$'+(index+1)).join(',')+') AS value',args)).rows[0].value;}
async function account(role='citizen'){await superuser();const id=randomUUID();await db.query('INSERT INTO auth.users(id) VALUES($1)',[id]);await db.query('UPDATE profiles SET role=$1 WHERE id=$2',[role,id]);return id;}
async function snapshot(tables){await superuser();const rows={};for(const table of tables)rows[table]=(await db.query('SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),\'[]\'::jsonb) AS data FROM '+table+' t')).rows[0].data;return rows;}
async function functionState(){return (await db.query("SELECT pg_get_functiondef(oid) AS definition,prosecdef,proowner::regrole::text AS owner,proacl::text AS acl FROM pg_proc WHERE oid='public.incident_resource_plan(uuid)'::regprocedure")).rows[0];}
async function auditFailure(action,run){
  await superuser();await db.exec('BEGIN');
  try{
    await db.query('ALTER TABLE public.incident_audit_logs ADD CONSTRAINT synthetic_reject_audit CHECK(action<>\''+action+'\') NOT VALID');
    await as(people.operator);
    await assert.rejects(run,/synthetic_reject_audit/);
  }finally{await db.exec('ROLLBACK');await superuser();}
}

try{
  await check('original_hashes_and_no_erasing_proposal_statements',async()=>{
    await sourceIdentities();
    for(const text of Object.values(contents))assert.doesNotMatch(text.replace(/--[^\n]*/g,''),/\b(?:DROP|TRUNCATE)\b|\bDELETE\s+FROM\b/i);
    assert.doesNotMatch(contents[files[0]],/CREATE(?:\s+OR\s+REPLACE)?\s+FUNCTION\s+public\.incident_resource_plan\b/i);
  });
  await db.exec(await readFile(join(root,'tests/fixtures/supabase-bootstrap.sql'),'utf8'));
  const loaded=[];
  // Approved canonical copies are verified above, then excluded from baseline
  // installation so the exact SQL below is applied once, never twice.
  for(const name of (await readdir(join(root,'supabase/migrations'))).filter(name=>name.endsWith('.sql')&&!Object.hasOwn(held,name)&&!Object.hasOwn(canonical,name)).sort()){
    await db.exec(await readFile(join(root,'supabase/migrations',name),'utf8'));loaded.push(name);
  }
  for(const [role,id] of Object.entries(people)){
    await db.query('INSERT INTO auth.users(id) VALUES($1)',[id]);
    await db.query('UPDATE profiles SET role=$1 WHERE id=$2',[[ 'operator','administrator','field_viewer'].includes(role)?role:role==='staffOnly'?'operator':'citizen',id]);
  }
  await as(people.owner);
  const source=await rpc('submit_report',['Synthetic immutable source marker 9876543210','Synthetic original landmark','web',randomUUID()]);
  await superuser();
  const historical=randomUUID(),need='11111111-1111-4111-8111-111111111111';
  await db.query("INSERT INTO incidents(id,created_by,title) VALUES($1,$2,'Synthetic historical report')",[historical,people.historical]);
  await db.query("INSERT INTO original_reports(incident_id,created_by,original_text,channel) VALUES($1,$2,'Synthetic historical exact text','web')",[historical,people.historical]);
  await db.query("INSERT INTO humanitarian_needs(id,incident_id,domain,title,urgency) VALUES($1,$2,'medical','Synthetic retained need','U1')",[need,source.incident_id]);
  await db.query("INSERT INTO response_resources(kind,name,need_domain,base,unit,capacity,reserved,checked_by) SELECT 'team','Synthetic resource '||lpad(n::text,3,'0'),'medical','Synthetic site','teams',2,1,$1 FROM generate_series(1,55) n",[people.operator]);
  await db.query('INSERT INTO response_reservations(incident_id,need_id,resource_id,quantity,approved_by) SELECT $1,$2,id,1,$3 FROM response_resources',[source.incident_id,need,people.operator]);
  await db.query("INSERT INTO incident_audit_logs(actor_id,actor_role,action) VALUES($1,'operator','synthetic_retained_global_staff_action')",[people.staffOnly]);
  const tables=(await db.query("SELECT schemaname||'.'||tablename AS name FROM pg_tables WHERE schemaname IN ('public','auth','storage') ORDER BY 1")).rows.map(row=>row.name);
  const preserved=await snapshot(tables),legacyDefinition=await functionState();
  await as(people.operator);const legacy=await rpc('incident_resource_plan',[source.incident_id]);await superuser();
  // Simulate broad creator defaults so explicit revokes, including TRUNCATE and
  // TRIGGER, are actually exercised rather than merely assumed from bootstrap.
  await db.exec('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO PUBLIC,anon,authenticated,service_role; ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO service_role;');
  await db.exec(contents[files[1]]);
  await check('retention_unit_is_independent_and_preserves_historical_author',async()=>{
    assert.equal((await db.query("SELECT count(*)::int AS n FROM pg_trigger WHERE tgname IN ('audit_staff_incident_state','audit_staff_need_state')")).rows[0].n,0);
    await assert.rejects(db.query('DELETE FROM auth.users WHERE id=$1',[people.historical]),/RETENTION_REVIEW_REQUIRED/);
    await assert.rejects(db.query('DELETE FROM auth.users WHERE id=$1',[people.staffOnly]),/RETENTION_REVIEW_REQUIRED/);
    assert.deepEqual(await snapshot(tables),preserved);
  });
  await db.exec(contents[files[0]]);await db.exec(contents[files[2]]);
  // Unit 04 remains deferred. Verify its immutable source identity, but do not
  // install even its synthetic indexes as part of this approved-units check.
  await check('approved_units_leave_existing_rows_and_legacy_definition_unchanged',async()=>{
    assert.deepEqual(await snapshot(tables),preserved);assert.deepEqual(await functionState(),legacyDefinition);
    assert.deepEqual((await db.query("SELECT to_regclass('public.operations_audit_by_action') AS operations,to_regclass('public.resource_capacity_audit_by_resource') AS resource")).rows,[{operations:null,resource:null}]);
  });
  await check('settings_acl_removes_broad_defaults_including_truncate_and_trigger',async()=>{
    for(const role of ['anon','authenticated','service_role'])for(const privilege of ['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']){
      const allowed=(await db.query("SELECT has_table_privilege($1,'public.review_waiting_settings',$2) AS allowed",[role,privilege])).rows[0].allowed;
      assert.equal(allowed,role==='authenticated'&&privilege==='SELECT',role+' '+privilege);
    }
  });
  await check('rpc_execute_acl_and_trigger_helpers_are_explicit',async()=>{
    const names=['validate_review_queue_query','review_queue_ids','save_review_waiting_policy','record_review_export','review_linked_source_heads','review_linked_source_page','review_audit_page','incident_resource_page','record_resource_capacity','review_operations_audit_page'];
    for(const row of (await db.query('SELECT oid,proname FROM pg_proc WHERE pronamespace=\'public\'::regnamespace AND proname=ANY($1)',[names])).rows){
      for(const role of ['anon','authenticated','service_role'])assert.equal((await db.query("SELECT has_function_privilege($1,$2::oid,'EXECUTE') AS allowed",[role,row.oid])).rows[0].allowed,role==='authenticated',row.proname+' '+role);
    }
    for(const name of ['protect_incident_retention()','audit_staff_incident_state()','audit_staff_need_state()'])for(const role of ['anon','authenticated','service_role'])assert.equal((await db.query("SELECT has_function_privilege($1,$2,'EXECUTE') AS allowed",[role,'public.'+name])).rows[0].allowed,false);
  });
  await check('staff_settings_read_rls_and_administrator_only_changes',async()=>{
    for(const role of ['owner','operator','administrator','field_viewer']){
      await as(people[role]);assert.equal((await db.query('SELECT * FROM review_waiting_settings')).rows.length,role==='owner'?0:1);
      if(role!=='administrator')await assert.rejects(rpc('save_review_waiting_policy',[{S0:10},'Synthetic checked policy']),/FORBIDDEN/);
    }
    await assert.rejects(db.query("UPDATE review_waiting_settings SET thresholds='{}'"),/permission denied/);
    await as(people.administrator);const answer=await rpc('save_review_waiting_policy',[{S0:10},'   Synthetic checked policy   ']);assert.equal(answer.version,2);
    assert.equal((await db.query("SELECT notes FROM incident_audit_logs WHERE action='waiting_policy_changed'")).rows[0].notes,'Synthetic checked policy');
  });
  await check('missing_settings_seed_fails_without_false_audit_success',async()=>{
    await superuser();const audit=(await db.query("SELECT count(*)::int AS n FROM incident_audit_logs WHERE action='waiting_policy_changed'")).rows[0].n;
    await db.exec('BEGIN');
    try{await db.exec('DELETE FROM review_waiting_settings WHERE singleton IS TRUE');await as(people.administrator);await assert.rejects(rpc('save_review_waiting_policy',[{S1:20},'Synthetic missing seed']),/REVIEW_WAITING_SETTINGS_MISSING/);}
    finally{await db.exec('ROLLBACK');await superuser();}
    assert.equal((await db.query("SELECT count(*)::int AS n FROM incident_audit_logs WHERE action='waiting_policy_changed'")).rows[0].n,audit);
    assert.equal((await db.query('SELECT version FROM review_waiting_settings')).rows[0].version,2);
  });
  await check('legacy_resource_plan_retains_complete_arrays_and_original_shape',async()=>{
    await as(people.operator);assert.deepEqual(await rpc('incident_resource_plan',[source.incident_id]),legacy);
    assert.equal(legacy.resources.length,55);assert.equal(legacy.reservations.length,55);assert.deepEqual(Object.keys(legacy).sort(),['reservations','resources']);
    for(const role of ['owner','field_viewer']){await as(people[role]);await assert.rejects(rpc('incident_resource_plan',[source.incident_id]),/FORBIDDEN/);}
  });
  await check('new_resource_pages_are_bounded_without_changing_legacy_readers',async()=>{
    await as(people.operator);const first=await rpc('incident_resource_page',[source.incident_id,0]),second=await rpc('incident_resource_page',[source.incident_id,1]);
    assert.equal(first.resources.length,50);assert.equal(first.reservations.length,50);assert.equal(first.hasMore,true);
    assert.equal(second.resources.length,5);assert.equal(second.reservations.length,5);assert.equal(second.hasMore,false);
    assert.equal(new Set([...first.resources,...second.resources].map(item=>item.id)).size,55);
  });
  let resource;
  await check('resource_audit_notes_are_masked_trimmed_and_machine_ids_retained',async()=>{
    await as(people.operator);resource=await rpc('record_resource_capacity',[null,null,{kind:'team',name:'Synthetic extra team',base:'Synthetic base',unit:'teams',needDomain:'medical'},3,'  Synthetic checked call 9876543210  ']);
    const event=(await db.query("SELECT notes,detail FROM incident_audit_logs WHERE action='resource_capacity_recorded' AND detail->>'resource_id'=$1",[resource.id])).rows[0];
    assert.equal(event.notes,event.notes.trim());assert.ok(!event.notes.includes('9876543210'));assert.equal(event.detail.resource_id,resource.id);assert.equal(event.detail.resource_created,true);
  });
  await check('raw_note_cap_rejects_surrounding_whitespace_before_any_write',async()=>{
    const before=(await db.query('SELECT count(*)::int AS n FROM response_resources')).rows[0].n;
    await assert.rejects(rpc('record_resource_capacity',[resource.id,resource.version,null,4,' '.repeat(1998)+'abc']),/INVALID_CAPACITY_OR_NOTES/);
    const updated=await rpc('record_resource_capacity',[resource.id,resource.version,null,4,' '.repeat(1997)+'abc']);assert.equal(updated.version,2);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM response_resources')).rows[0].n,before);
    resource=updated;
  });
  await check('capacity_version_and_reserved_capacity_guards_still_apply',async()=>{
    await assert.rejects(rpc('record_resource_capacity',[resource.id,1,null,5,'Synthetic stale version']),/VERSION_CONFLICT/);
    const held=legacy.resources[0];await assert.rejects(rpc('record_resource_capacity',[held.id,held.version,null,0,'Synthetic capacity below reservation']),/CAPACITY_RESERVED/);
  });
  await check('resource_update_rolls_back_when_audit_insert_fails',async()=>{
    const before=(await db.query('SELECT * FROM response_resources WHERE id=$1',[resource.id])).rows;
    await auditFailure('resource_capacity_recorded',()=>rpc('record_resource_capacity',[resource.id,resource.version,null,8,'Synthetic audit failure']));
    assert.deepEqual((await db.query('SELECT * FROM response_resources WHERE id=$1',[resource.id])).rows,before);
  });
  await check('staff_snapshots_record_before_after_without_private_field_values',async()=>{
    await as(people.operator);await rpc('review_incident',[source.incident_id,1,'edit',{severity:'S0',affected_people:7,title:'Private proposal title marker',reported_location:'Private proposal landmark marker',injuries:'Private proposal injury marker',explanation:'Private proposal explanation marker'},'Synthetic checked review']);
    await rpc('transition_need',[need,1,'ACKNOWLEDGED','Synthetic acknowledgement']);
    const events=(await db.query("SELECT actor_id,actor_role,created_at,detail FROM incident_audit_logs WHERE incident_id=$1 AND action IN ('incident_state_changed','need_state_changed')",[source.incident_id])).rows;
    assert.ok(events.length>=2);assert.ok(events.every(event=>event.actor_id===people.operator&&event.actor_role==='operator'&&event.created_at));
    assert.ok(events.some(event=>event.detail.previous_severity===null&&event.detail.severity==='S0'&&event.detail.affected_people===7));
    assert.ok(events.some(event=>event.detail.need_id===need&&event.detail.previous_status==='OPEN'&&event.detail.status==='ACKNOWLEDGED'));
    assert.doesNotMatch(JSON.stringify(events),/Private proposal|9876543210|"latitude"|"longitude"/);
  });
  await check('service_writes_do_not_impersonate_staff_and_direct_client_audit_is_denied',async()=>{
    await superuser();const before=(await db.query("SELECT count(*)::int AS n FROM incident_audit_logs WHERE action IN ('incident_state_changed','need_state_changed')")).rows[0].n;
    await as(people.operator,'service_role');await db.query("UPDATE incidents SET severity='S1' WHERE id=$1",[source.incident_id]);
    await superuser();assert.equal((await db.query("SELECT count(*)::int AS n FROM incident_audit_logs WHERE action IN ('incident_state_changed','need_state_changed')")).rows[0].n,before);
    await as(people.owner);await assert.rejects(db.query("INSERT INTO incident_audit_logs(actor_id,actor_role,action) VALUES($1,'operator','incident_state_changed')",[people.operator]),/permission denied/);
  });
  await check('failed_snapshot_insert_rolls_back_the_entire_human_edit',async()=>{
    await superuser();const before=(await db.query('SELECT * FROM incidents WHERE id=$1',[source.incident_id])).rows;
    await auditFailure('incident_state_changed',async()=>{const version=before[0].version;await rpc('review_incident',[source.incident_id,version,'edit',{severity:'S4'},'Synthetic atomic snapshot failure']);});
    assert.deepEqual((await db.query('SELECT * FROM incidents WHERE id=$1',[source.incident_id])).rows,before);
  });
  await check('demoted_staff_attribution_remains_protected_and_empty_accounts_remain_removable',async()=>{
    await superuser();await db.query("UPDATE profiles SET role='citizen' WHERE id=$1",[people.staffOnly]);
    await assert.rejects(db.query('DELETE FROM auth.users WHERE id=$1',[people.staffOnly]),/RETENTION_REVIEW_REQUIRED/);
    const empty=await account();await db.query('DELETE FROM auth.users WHERE id=$1',[empty]);assert.equal((await db.query('SELECT id FROM profiles WHERE id=$1',[empty])).rows.length,0);
  });
  await check('report_free_citizen_responder_removal_keeps_existing_gps_redaction',async()=>{
    const team=await account();await db.query('UPDATE auth.users SET email=$1,email_confirmed_at=now() WHERE id=$2',[team+'@example.test',team]);
    await as(people.operator);const assignment=await rpc('change_rescue_assignment',[source.report_id,0,'assign',team+'@example.test','Synthetic proposal team',true]);
    await as(team);const now=new Date().toISOString();await rpc('change_rescue_location',[source.report_id,assignment.assignmentRevision,randomUUID(),assignment.sessionVersion,'start',now,now,1,2,3]);
    await superuser();await db.query('DELETE FROM auth.users WHERE id=$1',[team]);
    await as(people.owner);const tracking=await rpc('read_rescue_tracking',[source.report_id]);assert.equal(tracking.assignment,null);assert.equal(tracking.teamPoint,null);
  });
  await sourceIdentities();
  console.log(JSON.stringify({kind:'sql_proposal_summary',passed,failed:0,inMemory:true,hostedCalls:0,loadedBaselineMigrations:loaded.length,archivedHeldOriginals:Object.keys(held),excludedCanonicalMigrations:Object.keys(canonical),appliedApprovedUnits:Object.values(canonical),deferredUnits:[files[3]],proposals:files.map(name=>({name,sha256:sha(contents[name])})),originalsUnchanged:true,canonicalBytesMatchApproved:true}));
}finally{await db.close();}
