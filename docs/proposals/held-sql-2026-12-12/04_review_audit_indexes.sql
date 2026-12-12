-- UNAPPLIED LOCAL REVIEW PROPOSAL: optional separate index rollout
-- Not in supabase/migrations; not approved for hosted execution. See README.md.

-- Requires a dedicated session outside any transaction block; do not batch in BEGIN.
SET lock_timeout='3s';
SET statement_timeout='30s';
CREATE INDEX CONCURRENTLY operations_audit_by_action ON public.incident_audit_logs(action,created_at DESC,id DESC) WHERE incident_id IS NULL;
CREATE INDEX CONCURRENTLY resource_capacity_audit_by_resource ON public.incident_audit_logs((detail->>'resource_id'),created_at DESC,id DESC) WHERE action='resource_capacity_recorded';
RESET statement_timeout;
RESET lock_timeout;
