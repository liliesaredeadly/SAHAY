import {PGlite} from '@electric-sql/pglite';
import {readFile, readdir} from 'node:fs/promises';
import {afterAll, beforeAll, beforeEach, expect, it} from 'vitest';
import type {RescueTask, RescueTrackingState} from '../types/rescue-tracking';

const db = new PGlite();
const [owner, team, second, unknown, staff] = Array.from({length:5}, () => crypto.randomUUID());
let report: string, incident: string;
let legacyReport: string;
const email = (id: string) => id+'@example.test';
const time = (offset = 0) => new Date(Date.now()+offset).toISOString();
async function as(id: string) {
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [id]);
  await db.exec('SET ROLE authenticated');
}
async function rpc<T = RescueTrackingState>(name: string, ...args: unknown[]): Promise<T> {
  const params = args.map((_, i) => '$'+(i+1)).join(',');
  return (await db.query<{v:T}>(`SELECT public.${name}(${params}) AS v`, args)).rows[0].v;
}
const read = () => rpc('read_rescue_tracking', report);
const assign = (revision=0, id=team, confirmed=true) => rpc('change_rescue_assignment', report, revision, 'assign', email(id).toUpperCase(), ' Boat One ', confirmed);
const revoke = (revision: number) => rpc('change_rescue_assignment', report, revision, 'revoke');
const list = () => rpc<RescueTask[]>('list_my_rescue_assignments');
const gps = (rev: number, session: string, base: number, action: string, captured=time(), latitude: unknown=1, start=captured, accuracy: unknown=2) =>
  rpc('change_rescue_location', report, rev, session, base, action, start, captured, latitude, 2, accuracy);
const status = (rev: number, control: number) => rpc('change_rescue_status', report, rev, control, 'arrived');
const access = (rev: number, allow: boolean, version?: number, session?: string) =>
  rpc('change_rescue_victim_access', report, rev, allow, version??null, session??null);
const victim = (session: string, base: number, action: string) => rpc<{version:number}>('change_report_location', report, session, base, action, time(),time(),3,4,5);
const manual = (version: number) => rpc('change_responder_location', report, version,'share','Manual','arrived',1,2,true);
async function adminQuery(sql: string, args: unknown[]=[]) {
  await db.exec('RESET ROLE');
  return db.query(sql,args);
}

beforeAll(async () => {
  await db.exec(await readFile('tests/fixtures/supabase-bootstrap.sql','utf8'));
  const trackingMigration='20261211102533_live_rescue_tracking.sql';
  for(const file of (await readdir('supabase/migrations')).filter(f=>f.endsWith('.sql') && f<trackingMigration).sort()) {
    const sql = await readFile('supabase/migrations/'+file,'utf8');
    if(sql.trim()) await db.exec(sql);
  }
  for(const id of [owner,team,second,unknown,staff]) {
    await db.query('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,$3)', [id,email(id),id===unknown?null:time()]);
  }
  await db.query("UPDATE profiles SET role='operator' WHERE id=$1",[staff]);
  await as(owner);
  legacyReport=(await rpc<{report_id:string}>('submit_report','Legacy flood report','Sector 1','web',crypto.randomUUID())).report_id;
  report=legacyReport; await victim(crypto.randomUUID(),0,'once');
  await as(staff); await manual(0);
  await db.exec('RESET ROLE');
  await db.exec(await readFile('supabase/migrations/'+trackingMigration,'utf8'));
},60_000);
beforeEach(async () => {
  await as(owner);
  const r = await rpc<{report_id:string;incident_id:string}>('submit_report','Flood report','Sector 1','web',crypto.randomUUID());
  report=r.report_id; incident=r.incident_id;
  await as(staff);
});
afterAll(()=>db.close());

it('restricts assignment, task context, eligibility and manual fallback', async () => {
  expect(await read()).toMatchObject({active:true,assignment:null,assignmentRevision:0,destination:null});
  for (const id of [unknown,owner,crypto.randomUUID()]) await expect(assign(0,id)).rejects.toThrow('ACCOUNT_NOT_ELIGIBLE');
  await expect(assign(0,team,false)).rejects.toThrow('INVALID_ASSIGNMENT');
  await manual(0);
  const a=await assign();
  expect(a).toMatchObject({assignmentRevision:1,assignment:{responderId:team,teamName:'Boat One'}});
  expect(await rpc('read_responder_location',report)).toMatchObject({marker:null,version:2});
  await expect(manual(2)).rejects.toThrow('INVALID_ASSIGNMENT');
  await expect(assign(0)).rejects.toThrow('VERSION_CONFLICT');
  await expect(gps(1,crypto.randomUUID(),a.sessionVersion,'start')).rejects.toThrow('FORBIDDEN');
  await as(second);
  expect(await list()).toEqual([]);
  await expect(read()).rejects.toThrow('FORBIDDEN');
  await as(team);
  expect(await list()).toContainEqual({reportId:report,title:'Rescue request',teamName:'Boat One',status:'on_the_way'});
  expect(await read()).toMatchObject({permissions:{canAssign:false,canPublish:true,canGrant:false}});
  await expect(revoke(1)).rejects.toThrow('FORBIDDEN');
  await expect(access(1,false)).rejects.toThrow('FORBIDDEN');
  await expect(rpc('read_report_location',report)).rejects.toThrow('FORBIDDEN');
  await as(staff);
  await revoke(1);
  const m = await rpc<{version:number}>('read_responder_location',report);
  await manual(m.version);
  await as(team);
  await expect(read()).rejects.toThrow('FORBIDDEN');
});

it('rejects ambiguous addresses and removes a deleted account’s assignment and coordinates', async () => {
  const temporary=crypto.randomUUID(), duplicate=crypto.randomUUID();
  await adminQuery('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ($1,$2,now()),($3,$2,now())',
    [temporary,email(temporary),duplicate]);
  await as(staff);
  await expect(assign(0,temporary)).rejects.toThrow('ACCOUNT_NOT_ELIGIBLE');
  await adminQuery('DELETE FROM auth.users WHERE id=$1',[duplicate]);
  await as(staff); const a=await assign(0,temporary);
  await as(temporary); await gps(1,crypto.randomUUID(),a.sessionVersion,'start');
  await adminQuery('DELETE FROM auth.users WHERE id=$1',[temporary]);
  await as(owner);
  expect(await read()).toMatchObject({assignmentRevision:2,assignment:null,teamPoint:null});
  await as(temporary); await expect(read()).rejects.toThrow('FORBIDDEN');
});

it('serializes GPS and tombstones independently of status, rejects invalid fixes, and redacts session IDs', async () => {
  const a=await assign(), session=crypto.randomUUID(), base=a.sessionVersion;
  await as(team);
  for (const [capture,lat,accuracy] of [[time(-80_000),1,1],[time(15_000),1,1],[time(),'NaN',1],[time(),1,'Infinity']] as const)
    await expect(gps(1,session,base,'start',capture,lat,capture,accuracy)).rejects.toThrow('INVALID_FIX');
  const started=time(-4000), first=await gps(1,session,base,'start',started);
  expect(first.teamPoint?.sessionId).toBe(session);
  expect(Date.parse(first.teamPoint!.expiresAt)-Date.parse(first.teamPoint!.startedAt)).toBe(900000);
  expect((await gps(1,session,base,'start')).teamPoint).toEqual(first.teamPoint);
  const update=await gps(1,session,base,'update',time(-1000),9);
  expect(update).toMatchObject({controlVersion:a.controlVersion,sessionVersion:base+1,teamPoint:{latitude:9,expiresAt:first.teamPoint!.expiresAt}});
  expect((await gps(1,session,base,'update',started,7)).teamPoint).toEqual(update.teamPoint);
  expect((await status(1,a.controlVersion)).controlVersion).toBe(a.controlVersion+1);
  await expect(status(1,a.controlVersion)).rejects.toThrow('VERSION_CONFLICT');
  await as(owner);
  expect((await read()).teamPoint?.sessionId).toBeNull();
  await as(team);
  const stopped=await gps(1,session,base,'stop');
  expect(stopped).toMatchObject({teamPoint:null,sessionVersion:base+2});
  await expect(gps(1,session,base,'update')).rejects.toThrow('SHARE_ENDED');
  const pending=crypto.randomUUID();
  await gps(1,pending,stopped.sessionVersion,'stop');
  await expect(gps(1,pending,stopped.sessionVersion,'start')).rejects.toThrow('SHARE_CHANGED');
});

it('requires an explicit exact 010 grant and prevents late allows after revoke, stop or reassign', async () => {
  const s=crypto.randomUUID(), next=crypto.randomUUID();
  await as(owner); await victim(s,0,'once');
  await as(staff); await assign();
  await adminQuery("UPDATE incidents SET location_verified=true,reported_location='Jetty',latitude=5,longitude=6 WHERE id=$1",[incident]);
  await as(team);
  expect(await read()).toMatchObject({victimPoint:null,victimAccess:{allowed:false,canAllow:false},destination:{label:'Jetty',latitude:5,longitude:6}});
  await as(owner);
  expect((await read()).victimAccess.canAllow).toBe(true);
  await expect(access(1,true,0,s)).rejects.toThrow('INVALID_GRANT');
  expect(await access(1,true,1,s)).toMatchObject({victimPoint:{sessionId:s},victimAccess:{allowed:true,canAllow:false}});
  await as(team);
  const granted=await read();
  expect(granted.victimPoint).toMatchObject({sessionId:null,expiresAt:granted.victimAccess.expiresAt});
  await as(owner);
  expect((await access(1,true,1,s)).victimAccess).toEqual(granted.victimAccess);
  await access(1,false);
  expect((await read()).victimAccess).toMatchObject({allowed:false,canAllow:false});
  await expect(access(1,true,1,s)).rejects.toThrow('INVALID_GRANT');
  await victim(s,0,'stop'); await victim(next,2,'live');
  expect((await read()).victimAccess.canAllow).toBe(true);
  await expect(access(1,true,1,s)).rejects.toThrow('INVALID_GRANT');
  expect((await access(1,true,3,next)).victimAccess.allowed).toBe(true);
  await victim(next,2,'stop');
  await as(team);
  expect(await read()).toMatchObject({victimAccess:{allowed:false},victimPoint:null});
  await as(staff); await assign(1,second);
  await as(owner); await expect(access(1,true,3,next)).rejects.toThrow('VERSION_CONFLICT');
  await as(second); expect((await read()).victimPoint).toBeNull();
  await as(team); await expect(read()).rejects.toThrow('FORBIDDEN');
});

it('clears the assignment and grant on relink and closure, including across reopening', async () => {
  const v=crypto.randomUUID(), s=crypto.randomUUID(), a=await assign();
  await as(team); await gps(1,s,a.sessionVersion,'start');
  await as(owner); await victim(v,0,'live'); await access(1,true,1,v);
  const parent=await rpc<{incident_id:string}>('submit_report','Another flood report','Sector 1','web',crypto.randomUUID());
  await adminQuery('UPDATE incidents SET canonical_incident_id=$2 WHERE id=$1',[incident,parent.incident_id]);
  await as(owner);
  expect(await read()).toMatchObject({assignment:null,teamPoint:null,assignmentRevision:2,victimAccess:{allowed:false}});
  await as(staff); const assigned=await assign(2);
  await as(team); await expect(gps(1,s,a.sessionVersion,'update')).rejects.toThrow('VERSION_CONFLICT');
  expect((await read()).victimPoint).toBeNull();
  await adminQuery("UPDATE incidents SET status='resolved' WHERE id=$1",[parent.incident_id]);
  await as(owner);
  expect(await read()).toMatchObject({active:false,assignment:null,teamPoint:null,victimPoint:null,assignmentRevision:4});
  expect((await access(0,false)).victimAccess.allowed).toBe(false);
  await adminQuery("UPDATE incidents SET status='active' WHERE id=$1",[parent.incident_id]);
  await as(staff); await expect(assign(assigned.assignmentRevision)).rejects.toThrow('VERSION_CONFLICT');
});

it('invalidates an open share on reassignment, including when the incoming responder is the same account', async () => {
  const s=crypto.randomUUID(),v=crypto.randomUUID(),first=await assign();
  await as(team); await gps(1,s,first.sessionVersion,'start');
  await as(owner); await victim(v,0,'once'); await access(1,true,1,v);
  await as(staff); const secondAssignment=await assign(1);
  expect(secondAssignment).toMatchObject({teamPoint:null,victimAccess:{allowed:false},assignmentRevision:2});
  await as(team);
  await expect(gps(1,s,first.sessionVersion,'update')).rejects.toThrow('VERSION_CONFLICT');
  expect((await read()).victimPoint).toBeNull();
  await as(owner);
  await expect(access(1,true,1,v)).rejects.toThrow('VERSION_CONFLICT');
  expect((await access(2,true,1,v)).victimAccess.allowed).toBe(true);
  await as(staff); await assign(2,second);
  await as(team); await expect(gps(2,s,first.sessionVersion,'stop')).rejects.toThrow('FORBIDDEN');
  await as(second); expect((await read()).victimPoint).toBeNull();
  await adminQuery("UPDATE incidents SET verification_status='rejected' WHERE id=$1",[incident]);
  await as(staff); expect((await read()).active).toBe(false);
  await expect(assign(4)).rejects.toThrow('INACTIVE_REPORT');
});

it('fences expired fixes and erases expired payloads through the existing worker entry point', async () => {
  const a=await assign(), s=crypto.randomUUID(), v=crypto.randomUUID();
  await as(owner); await victim(v,0,'once'); await access(1,true,1,v);
  await as(team); const first=await gps(1,s,a.sessionVersion,'start');
  await adminQuery("UPDATE rescue_tracking_state SET expires_at=now()-interval '1 second' WHERE report_id=$1",[report]);
  await adminQuery("UPDATE rescue_victim_grants SET expires_at=now()-interval '1 second' WHERE report_id=$1",[report]);
  await as(team);
  const expired=await read();
  expect(expired).toMatchObject({teamPoint:null,victimPoint:null,sessionVersion:first.sessionVersion+1});
  await expect(gps(1,s,a.sessionVersion,'update')).rejects.toThrow('SHARE_ENDED');
  await db.exec('RESET ROLE; SET ROLE service_role');
  await rpc('erase_expired_responder_locations');
  expect((await adminQuery('SELECT latitude,session_id FROM rescue_tracking_state WHERE report_id=$1',[report])).rows).toEqual([{latitude:null,session_id:null}]);
  expect((await adminQuery('SELECT report_id FROM rescue_victim_grants WHERE report_id=$1',[report])).rows).toEqual([]);
  await as(owner); await expect(access(1,true,1,v)).rejects.toThrow('INVALID_GRANT');
});

it('denies direct table access and grants only authenticated callers the six public RPCs', async () => {
  for(const role of ['anon','authenticated','service_role']) {
    await db.exec('RESET ROLE; SET ROLE '+role);
    for(const table of ['rescue_tracking_state','rescue_victim_grants']) {
      await expect(db.exec('SELECT * FROM '+table)).rejects.toThrow(/permission denied/);
      await expect(db.exec('DELETE FROM '+table)).rejects.toThrow(/permission denied/);
    }
    if(role!=='authenticated') {
      for(const call of [read, list, ()=>assign(), ()=>access(0,false), ()=>status(0,0), ()=>gps(0,crypto.randomUUID(),0,'stop')]) {
        await expect(call()).rejects.toThrow(/permission denied/);
      }
    }
  }
});

it('prepares empty location fences at intake without changing existing GPS versions', async () => {
  const fences=await adminQuery(`SELECT t.assignment_revision, t.session_version, v.version AS victim, m.version AS manual
    FROM rescue_tracking_state t JOIN reporter_location_state v USING(report_id)
    JOIN responder_location_state m USING(report_id) WHERE t.report_id=$1`, [report]);
  expect(fences.rows).toEqual([{assignment_revision:0,session_version:0,victim:0,manual:0}]);
  await as(owner);
  expect(await rpc('read_rescue_tracking',legacyReport)).toMatchObject({assignmentRevision:0,victimPoint:{latitude:3}});
  expect(await rpc('read_report_location',legacyReport)).toMatchObject({version:1,marker:{mode:'once'}});
  expect(await rpc('read_responder_location',legacyReport)).toMatchObject({version:1,marker:{teamName:'Manual'}});
});

it('clears soft-deleted responders and rejects a retained JWT', async () => {
  const removed=crypto.randomUUID(), session=crypto.randomUUID();
  await adminQuery('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())',[removed,email(removed)]);
  await as(staff); const a=await assign(0,removed);
  await as(removed); await gps(1,crypto.randomUUID(),a.sessionVersion,'start');
  await as(owner); await victim(session,0,'live'); await access(1,true,1,session);
  await adminQuery('UPDATE auth.users SET deleted_at=now() WHERE id=$1',[removed]);
  await as(owner);
  expect(await read()).toMatchObject({assignmentRevision:2,assignment:null,teamPoint:null,victimAccess:{allowed:false}});
  await as(removed);
  await expect(read()).rejects.toThrow('FORBIDDEN');
  await expect(list()).rejects.toThrow('FORBIDDEN');
  await as(staff); await expect(assign(2,removed)).rejects.toThrow('ACCOUNT_NOT_ELIGIBLE');
});

it('denies tracking with a deleted operator or report-owner account', async () => {
  await assign();
  await db.exec('BEGIN');
  try {
    await adminQuery('UPDATE auth.users SET deleted_at=now() WHERE id=$1',[staff]);
    await as(staff);
    await expect(read()).rejects.toThrow('FORBIDDEN');
  } finally {
    await db.exec('ROLLBACK');
  }
  await db.exec('BEGIN');
  try {
    await adminQuery('UPDATE auth.users SET deleted_at=now() WHERE id=$1',[owner]);
    await as(team);
    expect((await list()).some(task=>task.reportId===report)).toBe(false);
    await expect(read()).rejects.toThrow('FORBIDDEN');
  } finally {
    await db.exec('ROLLBACK');
  }
});

it('checks expiry at response construction even inside a delayed statement', async () => {
  const session=crypto.randomUUID();
  await assign();
  await as(owner); await victim(session,0,'once'); await access(1,true,1,session);
  await as(team);
  await db.exec('RESET ROLE');
  // A mutation can wait on another transaction. Sample the same two instants inside a single statement.
  await db.exec(`DO $check$
    DECLARE started timestamptz := statement_timestamp();
    BEGIN
      UPDATE rescue_victim_grants SET expires_at=started+interval '1 millisecond' WHERE report_id='${report}';
      WHILE clock_timestamp()<=started+interval '1 millisecond' LOOP NULL; END LOOP;
      IF (public.read_rescue_tracking('${report}')->'victimAccess'->>'allowed')::boolean THEN
        RAISE EXCEPTION 'Consent expired while the request waited';
      END IF;
    END $check$`);
});
