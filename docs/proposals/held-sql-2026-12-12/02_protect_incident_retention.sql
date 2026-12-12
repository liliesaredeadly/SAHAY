-- UNAPPLIED LOCAL REVIEW PROPOSAL: independent account/profile retention guard
-- Not in supabase/migrations; not approved for hosted execution. See README.md.

BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';

-- Auth account deletion cascades into profiles. Refuse that cascade while a
-- permanent operational source or human staff decision still needs its identity.
-- This guard deliberately has no caller, account-metadata, or QA exemption.
CREATE FUNCTION public.protect_incident_retention() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF EXISTS(SELECT 1 FROM public.incidents WHERE created_by=OLD.id)
    OR EXISTS(SELECT 1 FROM public.original_reports WHERE created_by=OLD.id)
    OR EXISTS(SELECT 1 FROM public.media_assets WHERE created_by=OLD.id)
    OR EXISTS(SELECT 1 FROM public.incident_audit_logs WHERE actor_id=OLD.id AND actor_role IN ('operator','administrator'))
    OR EXISTS(SELECT 1 FROM public.verification_records WHERE actor_id=OLD.id)
    OR EXISTS(SELECT 1 FROM public.resolution_records WHERE actor_id=OLD.id)
    OR EXISTS(SELECT 1 FROM public.duplicate_links WHERE actor_id=OLD.id)
    OR EXISTS(SELECT 1 FROM public.response_resources WHERE checked_by=OLD.id)
    OR EXISTS(SELECT 1 FROM public.response_reservations WHERE approved_by=OLD.id)
  THEN
    RAISE EXCEPTION 'RETENTION_REVIEW_REQUIRED' USING ERRCODE='P0001';
  END IF;
  -- A report-free citizen responder may still be deleted. Existing Auth/profile
  -- cascades redact their temporary assignment/GPS; citizen-only GPS audit does
  -- not become an account-retention override or a permanent staff-decision trail.
  RETURN OLD;
END$$;
REVOKE ALL ON FUNCTION public.protect_incident_retention() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER protect_incident_retention BEFORE DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_incident_retention();

NOTIFY pgrst,'reload schema';
COMMIT;
