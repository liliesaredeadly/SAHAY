import 'server-only';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {z} from 'zod';
import {dbError} from '../../lib/security/http';
import {maskPii, maskStrings} from '../../lib/security/pii';
import type {duplicateInput, needInput, reviewInput} from './requests';
import {checkOperation} from './operation-errors';

const databaseFields: Record<string, string> = {
  disasterDomain: 'disaster_domain',
  reportedLocation: 'reported_location',
  affectedPeople: 'affected_people',
};

export async function reviewIncident(db: SupabaseClient, id: string, input: z.infer<typeof reviewInput>) {
  const changes = ['approve_resource','release_resource'].includes(input.action) ? input.changes : Object.fromEntries(Object.entries(maskStrings(input.changes ?? {}))
    .map(([field, value]) => [databaseFields[field] ?? field, value]));
  const {data, error} = await db.rpc('review_incident', {
    p_incident_id: id,
    p_version: input.version,
    p_action: input.action,
    p_changes: changes,
    p_notes: input.notes ? maskPii(input.notes) : null,
  });
  checkOperation(error);
  return data;
}

export async function transitionNeed(db: SupabaseClient, id: string, input: z.infer<typeof needInput>) {
  const {data, error} = await db.rpc('transition_need', {
    p_need_id: id, p_version: input.version, p_status: input.status,
    p_notes: input.notes ? maskPii(input.notes) : null,
  });
  dbError(error);
  return data;
}

export async function linkDuplicate(db: SupabaseClient, id: string, input: z.infer<typeof duplicateInput>) {
  const {data, error} = await db.rpc('link_duplicate', {
    p_incident_id: id, p_canonical_id: input.canonicalId,
    p_version: input.version, p_notes: maskPii(input.notes),
  });
  dbError(error);
  return data;
}
