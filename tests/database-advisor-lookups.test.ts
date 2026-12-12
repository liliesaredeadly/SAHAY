import { PGlite } from '@electric-sql/pglite';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';

const db = new PGlite();
const citizen = '10000000-0000-4000-8000-000000000001';
const operator = '10000000-0000-4000-8000-000000000002';

beforeAll(async () => {
  await db.exec(await readFile('tests/fixtures/supabase-bootstrap.sql', 'utf8'));
  const directory = 'supabase/migrations';
  for (const file of (await readdir(directory)).filter(name => name.endsWith('.sql')).sort()) {
    await db.exec(await readFile(join(directory, file), 'utf8'));
  }
  await db.query('INSERT INTO auth.users (id) VALUES ($1), ($2)', [citizen, operator]);
  await db.query("UPDATE public.profiles SET role = 'operator' WHERE id = $1", [operator]);
  await db.query(`INSERT INTO public.weather_areas (owner_id, state, district, language)
    VALUES ($1, 'Kerala', 'Kannur', 'en'), ($2, 'Kerala', 'Kollam', 'en')`, [citizen, operator]);
});

afterAll(() => db.close());

it('preserves owner-only weather access and operator profile access across identity changes', async () => {
  try {
    await db.exec('SET ROLE anon');
    await expect(db.query('SELECT id FROM public.profiles')).rejects.toThrow(/permission denied/);
    await expect(db.query('SELECT owner_id FROM public.weather_areas')).rejects.toThrow(/permission denied/);

    await db.exec('RESET ROLE; SET ROLE authenticated');
    for (const [identity, visibleProfiles] of [[citizen, [citizen]], [operator, [citizen, operator]]] as const) {
      await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [identity]);
      expect((await db.query('SELECT id FROM public.profiles ORDER BY id')).rows)
        .toEqual(visibleProfiles.map(id => ({ id })));
      expect((await db.query('SELECT owner_id FROM public.weather_areas')).rows)
        .toEqual([{ owner_id: identity }]);
      await expect(db.query('SELECT sms_phone FROM public.weather_areas')).rejects.toThrow(/permission denied/);
    }
  } finally {
    await db.exec('RESET ROLE');
  }
});

it('covers the reported foreign keys with valid, unfiltered leading btree keys', async () => {
  const expected = [
    'ai_assessments.job_id', 'ai_assessments.report_id',
    'duplicate_links.actor_id', 'duplicate_links.canonical_id',
    'extracted_evidence.assessment_id', 'extracted_evidence.incident_id',
    'incident_audit_logs.actor_id', 'incidents.canonical_incident_id', 'incidents.created_by',
    'media_assets.created_by',
    'resolution_records.actor_id', 'resolution_records.incident_id', 'resolution_records.need_id',
    'resource_suggestions.incident_id',
    'response_reservations.approved_by', 'response_reservations.resource_id', 'response_resources.checked_by',
    'review_priority_samples.audit_id', 'verification_records.actor_id', 'verification_records.incident_id',
  ];
  const { rows } = await db.query<{ key: string }>(`
    SELECT t.relname || '.' || a.attname AS key
    FROM pg_constraint fk
    JOIN pg_class t ON t.oid = fk.conrelid
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = fk.conkey[1]
    WHERE fk.contype = 'f' AND fk.connamespace = 'public'::regnamespace AND cardinality(fk.conkey) = 1
      AND EXISTS (
        SELECT 1 FROM pg_index i
        JOIN pg_class idx ON idx.oid = i.indexrelid
        JOIN pg_am am ON am.oid = idx.relam
        WHERE i.indrelid = t.oid AND i.indkey[0] = a.attnum AND i.indisvalid AND i.indisready
          AND i.indpred IS NULL AND am.amname = 'btree'
      )
  `);
  expect(expected.filter(key => !rows.some(row => row.key === key))).toEqual([]);
});
