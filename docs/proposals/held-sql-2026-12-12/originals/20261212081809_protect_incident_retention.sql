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

-- These are statement-level row snapshots, alongside the existing completed
-- action/notes/version records. Do not guess a later RPC version: some existing
-- review routines update facts and increment their version in separate statements.
CREATE FUNCTION public.audit_staff_incident_state() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=auth.uid(); actor_role text; field text; changed text[]:='{}'; old_values jsonb; new_values jsonb;
BEGIN
  IF actor IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' THEN RETURN NEW; END IF;
  SELECT p.role INTO actor_role FROM public.profiles p WHERE p.id=actor;
  IF actor_role IS NULL OR actor_role NOT IN ('operator','administrator') THEN RETURN NEW; END IF;
  old_values:=to_jsonb(OLD);new_values:=to_jsonb(NEW);
  FOREACH field IN ARRAY ARRAY['status','verification_status','severity','affected_people','title','reported_location','injuries','explanation','location_verified','disaster_domain'] LOOP
    IF (old_values->field) IS DISTINCT FROM (new_values->field) THEN changed:=array_append(changed,field); END IF;
  END LOOP;
  IF cardinality(changed)=0 THEN RETURN NEW; END IF;
  INSERT INTO public.incident_audit_logs(incident_id,actor_id,actor_role,action,detail)
    VALUES(NEW.id,actor,actor_role,'incident_state_changed',jsonb_build_object(
      'previous_status',OLD.status,'status',NEW.status,
      'previous_verification_status',OLD.verification_status,'verification_status',NEW.verification_status,
      'previous_severity',OLD.severity,'severity',NEW.severity,
      'previous_affected_people',OLD.affected_people,'affected_people',NEW.affected_people,
      'previous_version',OLD.version,'version',NEW.version,'changed_fields',changed));
  RETURN NEW;
END$$;

CREATE FUNCTION public.audit_staff_need_state() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=auth.uid(); actor_role text; field text; changed text[]:='{}'; old_values jsonb; new_values jsonb;
BEGIN
  IF actor IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' THEN RETURN NEW; END IF;
  SELECT p.role INTO actor_role FROM public.profiles p WHERE p.id=actor;
  IF actor_role IS NULL OR actor_role NOT IN ('operator','administrator') THEN RETURN NEW; END IF;
  old_values:=to_jsonb(OLD);new_values:=to_jsonb(NEW);
  FOREACH field IN ARRAY ARRAY['status','urgency','domain','title','explanation'] LOOP
    IF (old_values->field) IS DISTINCT FROM (new_values->field) THEN changed:=array_append(changed,field); END IF;
  END LOOP;
  IF cardinality(changed)=0 THEN RETURN NEW; END IF;
  INSERT INTO public.incident_audit_logs(incident_id,actor_id,actor_role,action,detail)
    VALUES(NEW.incident_id,actor,actor_role,'need_state_changed',jsonb_build_object(
      'need_id',NEW.id,'need_domain',NEW.domain,
      'previous_status',OLD.status,'status',NEW.status,
      'previous_urgency',OLD.urgency,'urgency',NEW.urgency,
      'previous_version',OLD.version,'version',NEW.version,'changed_fields',changed));
  RETURN NEW;
END$$;
REVOKE ALL ON FUNCTION public.audit_staff_incident_state(),public.audit_staff_need_state() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER audit_staff_incident_state AFTER UPDATE ON public.incidents FOR EACH ROW EXECUTE FUNCTION public.audit_staff_incident_state();
CREATE TRIGGER audit_staff_need_state AFTER UPDATE ON public.humanitarian_needs FOR EACH ROW EXECUTE FUNCTION public.audit_staff_need_state();
NOTIFY pgrst,'reload schema';
COMMIT;
