import {afterAll, beforeAll, beforeEach, expect, it} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFile, readdir} from 'node:fs/promises';
import {resolve} from 'node:path';

const db = new PGlite();
const [owner, other, viewer, operator, admin] = Array.from({length:5}, () => crypto.randomUUID());
let report: string;
let session: string;
let start: number;

async function as(id: string) {
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[id]);
  await db.exec('SET ROLE authenticated');
}
type Result = {version:number; marker:{sessionId:string|null;mode:string;latitude:number;longitude:number;accuracy:number;expiresAt:string|null;startedAt:string} | null};
async function rpc<T>(name: string, args: unknown[]) {
  const res = await db.query<{value:T}>(`SELECT public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) AS value`,args);
  return res.rows[0].value;
}
const read = () => rpc<Result>('read_report_location', [report]);
const write = (action:string, timestamp=start, latitude=21, base=0, id=session) =>
  rpc<Result>('change_report_location',[report,id,base,action,new Date(start),new Date(timestamp),latitude,88,12]);
const stop = (base=0,id=session) => rpc<Result>('change_report_location',[report,id,base,'stop']);
beforeAll(async () => {
  await db.exec(await readFile(resolve('tests/fixtures/supabase-bootstrap.sql'),'utf8'));
  for (const file of (await readdir('supabase/migrations')).filter(file=>file.endsWith('.sql') && file <= '202612100010_report_locations.sql').sort()) {
    await db.exec(await readFile(resolve('supabase/migrations',file),'utf8'));
  }
  await db.query('INSERT INTO auth.users(id) SELECT unnest($1::uuid[])',[[owner, other, viewer, operator, admin]]);
  await db.query("UPDATE profiles SET role='field_viewer' WHERE id=$1",[viewer]);
  await db.query("UPDATE profiles SET role='operator' WHERE id=$1",[operator]);
  await db.query("UPDATE profiles SET role='administrator' WHERE id=$1",[admin]);
},60_000);
beforeEach(async () => {
  await as(owner);
  const row = await rpc<{report_id:string}>('submit_report',['Water by school','School','web',crypto.randomUUID()]);
  report=row.report_id; session=crypto.randomUUID(); start=Date.now()-2500;
});
afterAll(() => db.close());

it('limits access to the sender and reviewers and preserves the independent incident location', async () => {
  expect(await read()).toEqual({version:0,marker:null});
  const saved = await write('once');
  expect(saved.marker).toMatchObject({mode:'once',latitude:21,longitude:88,sessionId:session,expiresAt:null});
  await expect(write('update',start+1000,22)).rejects.toThrow('SHARE_ENDED');
  for (const id of [other,viewer]) {
    await as(id);
    await expect(read()).rejects.toThrow('FORBIDDEN');
    await expect(write('once')).rejects.toThrow('FORBIDDEN');
    await expect(stop()).rejects.toThrow('FORBIDDEN');
    await expect(db.query('SELECT * FROM reporter_location_state')).rejects.toThrow(/permission denied/);
  }
  for (const id of [operator,admin]) {
    await as(id);
    expect((await read()).marker).toMatchObject({mode:'once',sessionId:null});
    await expect(stop()).rejects.toThrow('FORBIDDEN');
    expect((await db.query('SELECT latitude,longitude,location_verified FROM incidents i JOIN original_reports r ON r.incident_id=i.id WHERE r.id=$1',[report])).rows)
      .toEqual([{latitude:null,longitude:null,location_verified:false}]);
  }
  await db.exec('RESET ROLE; SET ROLE anon');
  await expect(read()).rejects.toThrow(/permission denied/);
});
it('overwrites only the newest fix and fences old updates, cancellations and starts', async () => {
  const first = await write('live');
  expect(Date.parse(first.marker!.expiresAt!) - Date.parse(first.marker!.startedAt)).toBe(900_000);
  expect((await write('update',start+2000,24)).marker?.latitude).toBe(24);
  expect((await write('update',start+1000,22)).marker?.latitude).toBe(24);
  expect((await write('live')).marker?.latitude).toBe(24);
  expect(await stop()).toEqual({version:2,marker:null});
  await expect(write('update')).rejects.toThrow('SHARE_ENDED');
  await expect(write('live')).rejects.toThrow('SHARE_CHANGED');
  await write('once',start,23,2,crypto.randomUUID());
  expect((await stop()).marker?.latitude).toBe(23);
});
it('fences a cancellation before the first packet and prevents restarting an expired live share', async () => {
  expect(await stop()).toEqual({version:1,marker:null});
  await expect(write('live')).rejects.toThrow('SHARE_CHANGED');
  await write('live',start,24,1);
  await db.exec('RESET ROLE');
  await db.query("UPDATE reporter_location_state SET expires_at=now()-interval '1 second' WHERE report_id=$1",[report]);
  await as(operator);
  expect((await read()).marker).toBeNull();
  await as(owner);
  await expect(write('update',start,24,1)).rejects.toThrow('SHARE_ENDED');
  await expect(write('live',start,24,1)).rejects.toThrow('SHARE_CHANGED');
});
it('rejects old device observations and invalid coordinates',async () => {
  await expect(write('live',start-120_000)).rejects.toThrow('INVALID_FIX');
  await expect(write('once',start,91)).rejects.toThrow('INVALID_FIX');
  expect((await read()).marker).toBeNull();
});
