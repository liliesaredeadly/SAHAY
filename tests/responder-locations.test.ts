import {PGlite} from '@electric-sql/pglite';
import {readFile, readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {afterAll, beforeAll, beforeEach, expect, it} from 'vitest';

const db = new PGlite();
const [owner, other, viewer, operator, admin] = Array.from({length: 5}, () => crypto.randomUUID());
type Report = {report_id: string; incident_id: string};
type State = {version: number; marker: null | {
  teamName: string; status: string; latitude: number; longitude: number; updatedAt: string; expiresAt: string;
}};
let source: Report;

async function as(id: string) {
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [id]);
  await db.exec('SET ROLE authenticated');
}
async function rpc<T>(name: string, args: unknown[]) {
  const params = args.map((_, index) => '$' + (index + 1)).join(',');
  const result = await db.query<{value: T}>(`SELECT public.${name}(${params}) AS value`, args);
  return result.rows[0].value;
}
const submit = () => rpc<Report>('submit_report', ['Floodwater rising', 'Ward 3', 'web', crypto.randomUUID()]);
const read = (report = source) => rpc<State>('read_responder_location', [report.report_id]);
const share = (version: number, report = source) =>
  rpc<State>('change_responder_location', [report.report_id, version, 'share', '  Boat Eight  ', 'on_the_way', 22.04, 88.15, true]);
const stop = (version: number, report = source) => rpc<State>('change_responder_location', [report.report_id, version, 'stop']);

beforeAll(async () => {
  await db.exec(await readFile('tests/fixtures/supabase-bootstrap.sql', 'utf8'));
  for (const file of (await readdir('supabase/migrations')).filter(f => f.endsWith('.sql') && f <= '202612100013_responder_locations.sql').sort()) {
    await db.exec(await readFile(resolve('supabase/migrations', file), 'utf8'));
  }
  await db.query('INSERT INTO auth.users(id) SELECT unnest($1::uuid[])', [[owner, other, viewer, operator, admin]]);
  for (const [id, role] of [[viewer, 'field_viewer'], [operator, 'operator'], [admin, 'administrator']]) {
    await db.query('UPDATE profiles SET role=$2 WHERE id=$1', [id, role]);
  }
}, 60_000);
beforeEach(async () => {
  await as(owner);
  source = await submit();
  await as(operator);
});
afterAll(() => db.close());

it('limits manual publishing to staff and reads to staff and the original owner', async () => {
  expect(await read()).toEqual({version: 0, marker: null});
  const saved = await share(0);
  expect(saved).toMatchObject({version: 1, marker: {teamName: 'Boat Eight', status: 'on_the_way', latitude: 22.04, longitude: 88.15}});
  expect(Date.parse(saved.marker!.expiresAt) - Date.parse(saved.marker!.updatedAt)).toBe(30 * 60 * 1000);
  for (const id of [owner, other, viewer, operator, admin]) {
    await as(id);
    if ([owner, operator, admin].includes(id)) expect(await read()).toEqual(saved);
    else await expect(read()).rejects.toThrow('FORBIDDEN');
    if (![operator, admin].includes(id)) {
      await expect(share(1)).rejects.toThrow('FORBIDDEN');
      await expect(stop(1)).rejects.toThrow('FORBIDDEN');
    }
    await expect(db.query('SELECT * FROM public.responder_location_state')).rejects.toThrow(/permission denied/);
    await expect(db.query('UPDATE public.responder_location_state SET latitude=0')).rejects.toThrow(/permission denied/);
    await expect(rpc('erase_expired_responder_locations', [])).rejects.toThrow(/permission denied/);
  }
  expect(await stop(1)).toEqual({version: 2, marker: null});
  await db.exec('RESET ROLE');
  expect((await db.query('SELECT latitude,longitude,team_name FROM responder_location_state WHERE report_id=$1', [source.report_id])).rows)
    .toEqual([{latitude: null, longitude: null, team_name: null}]);
  expect((await db.query("SELECT actor_id,action,detail,notes FROM incident_audit_logs WHERE incident_id=$1 AND action LIKE 'responder_location_%' ORDER BY created_at", [source.incident_id])).rows)
    .toEqual([{actor_id: operator, action: 'responder_location_shared', detail: {}, notes: null},
      {actor_id: admin, action: 'responder_location_stopped', detail: {}, notes: null}]);
  await db.exec('SET ROLE anon');
  await expect(read()).rejects.toThrow(/permission denied/);
  await expect(share(2)).rejects.toThrow(/permission denied/);
});

it('rejects invalid or unconfirmed positions without changing the version', async () => {
  const values: unknown[] = [source.report_id, 0, 'share', 'Boat', 'arrived', -90, 180, true];
  for (const [index, bad] of [[2, null], [2, 'invent'], [3, ' '], [3, null], [3, 'x'.repeat(81)], [3, 'a\nb'],
    [4, 'unknown'], [4, null], [5, 91], [5, 'NaN'], [5, null], [6, 'Infinity'], [6, -181], [6, null], [7, false], [7, null]] as const) {
    const args = values.slice();
    args[index] = bad;
    await expect(rpc('change_responder_location', args)).rejects.toThrow('INVALID_RESPONSE_LOCATION');
  }
  expect(await read()).toEqual({version: 0, marker: null});
  expect(await rpc('change_responder_location', values)).toMatchObject({version: 1, marker: {latitude: -90, longitude: 180, status: 'arrived'}});
});

it('accepts one write per version and fences delayed changes after stop', async () => {
  const attempts = await Promise.allSettled([share(0), share(0)]);
  expect(attempts.filter(result => result.status === 'fulfilled')).toHaveLength(1);
  expect(String(attempts.find(result => result.status === 'rejected')?.reason)).toContain('VERSION_CONFLICT');
  await expect(stop(0)).rejects.toThrow('VERSION_CONFLICT');
  expect(await stop(1)).toEqual({version: 2, marker: null});
  await expect(share(1)).rejects.toThrow('VERSION_CONFLICT');
  expect((await share(2)).version).toBe(3);
});

it('hides and fences expired positions before cleanup, then erases the details once', async () => {
  await share(0);
  await db.exec('RESET ROLE');
  await db.query("UPDATE responder_location_state SET expires_at=now()-interval '1 second' WHERE report_id=$1", [source.report_id]);
  await as(operator);
  expect(await read()).toEqual({version: 2, marker: null});
  await expect(share(1)).rejects.toThrow('VERSION_CONFLICT');
  await db.exec('RESET ROLE; SET ROLE service_role');
  await rpc('erase_expired_responder_locations', []);
  await rpc('erase_expired_responder_locations', []);
  await db.exec('RESET ROLE');
  expect((await db.query('SELECT latitude,longitude,team_name FROM responder_location_state WHERE report_id=$1', [source.report_id])).rows)
    .toEqual([{latitude: null, longitude: null, team_name: null}]);
  await as(operator);
  expect(await read()).toEqual({version: 2, marker: null});
  expect((await share(2)).version).toBe(3);
});

it('ends a linked source share independently, then clears both owners’ shares on canonical closure', async () => {
  await as(other);
  const canonical = await submit();
  await db.exec('RESET ROLE');
  await db.query("UPDATE incidents SET disaster_domain='flood' WHERE id=ANY($1::uuid[])", [[canonical.incident_id, source.incident_id]]);
  await as(operator);
  await share(0);
  await share(0, canonical);
  const incident = await db.query<{version: number}>('SELECT version FROM incidents WHERE id=$1', [source.incident_id]);
  await rpc('link_duplicate', [source.incident_id, canonical.incident_id, incident.rows[0].version, 'Same area']);
  expect(await read()).toEqual({version: 2, marker: null});
  expect((await read(canonical)).marker?.teamName).toBe('Boat Eight');
  await expect(share(1)).rejects.toThrow('VERSION_CONFLICT');
  await share(2);
  await as(owner);
  await expect(read(canonical)).rejects.toThrow('FORBIDDEN');
  await as(other);
  await expect(read()).rejects.toThrow('FORBIDDEN');
  await db.exec('RESET ROLE');
  await db.query("UPDATE incidents SET status='resolved' WHERE id=$1", [canonical.incident_id]);
  await as(operator);
  expect(await read()).toEqual({version: 4, marker: null});
  expect(await read(canonical)).toEqual({version: 2, marker: null});
  await expect(share(4)).rejects.toThrow('INACTIVE_REPORT');
  expect(await stop(4)).toEqual({version: 5, marker: null});
  await db.exec('RESET ROLE');
  await db.query("UPDATE incidents SET status='active' WHERE id=$1", [canonical.incident_id]);
  await as(operator);
  expect(await read()).toEqual({version: 5, marker: null});
  await expect(share(3)).rejects.toThrow('VERSION_CONFLICT');
});

it('fences a pending first share across rejection and reopening', async () => {
  await db.exec('RESET ROLE');
  await db.query("UPDATE incidents SET status='rejected',verification_status='rejected' WHERE id=$1", [source.incident_id]);
  await as(operator);
  expect(await read()).toEqual({version: 1, marker: null});
  await expect(share(1)).rejects.toThrow('INACTIVE_REPORT');
  await db.exec('RESET ROLE');
  await db.query("UPDATE incidents SET status='active',verification_status='needs_verification' WHERE id=$1", [source.incident_id]);
  await as(operator);
  await expect(share(0)).rejects.toThrow('VERSION_CONFLICT');
  expect((await share(1)).version).toBe(2);
});
