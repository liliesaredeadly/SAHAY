BEGIN;

-- No history or realtime publication. The row survives revocation to fence delayed writes.
CREATE TABLE public.rescue_tracking_state (
  report_id uuid PRIMARY KEY REFERENCES public.original_reports(id) ON DELETE CASCADE,
  assignment_revision bigint NOT NULL DEFAULT 0,
  control_version bigint NOT NULL DEFAULT 0,
  session_version bigint NOT NULL DEFAULT 0,
  responder_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  team_name text,
  status text CHECK (status IN ('on_the_way','arrived')),
  assigned_at timestamptz,
  session_id uuid,
  started_at timestamptz,
  expires_at timestamptz,
  captured_at timestamptz,
  received_at timestamptz,
  latitude double precision CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision CHECK (longitude BETWEEN -180 AND 180),
  accuracy double precision CHECK (accuracy >= 0 AND accuracy < 'Infinity'::double precision),
  consumed_victim_version bigint NOT NULL DEFAULT 0,
  closed_victim_version bigint NOT NULL DEFAULT 0,
  CHECK (num_nonnulls(responder_id,team_name,status,assigned_at) IN (0,4)),
  CHECK (num_nonnulls(session_id,started_at,expires_at,captured_at,received_at,latitude,longitude,accuracy) IN (0,8)),
  CHECK (responder_id IS NOT NULL OR session_id IS NULL)
);
CREATE INDEX rescue_assigned_tasks ON public.rescue_tracking_state(responder_id,assigned_at DESC,report_id)
  WHERE responder_id IS NOT NULL;
CREATE INDEX rescue_expired_points ON public.rescue_tracking_state(expires_at) WHERE expires_at IS NOT NULL;

CREATE TABLE public.rescue_victim_grants (
  report_id uuid PRIMARY KEY REFERENCES public.rescue_tracking_state(report_id) ON DELETE CASCADE,
  responder_id uuid NOT NULL,
  assignment_revision bigint NOT NULL,
  location_version bigint NOT NULL,
  session_id uuid NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX rescue_expired_grants ON public.rescue_victim_grants(expires_at);
ALTER TABLE public.rescue_tracking_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rescue_victim_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rescue_tracking_state,public.rescue_victim_grants FROM PUBLIC,anon,authenticated,service_role;

-- Intake owns the original report row here. Allocate each empty privacy fence now so a later
-- incident-locked operation never needs a foreign-key lock on that report. Worker completion
-- and media/retry logging can already hold the report while obtaining an incident lock.
CREATE FUNCTION public.initialize_rescue_fences() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  INSERT INTO public.rescue_tracking_state(report_id) VALUES (NEW.id);
  INSERT INTO public.reporter_location_state(report_id) VALUES (NEW.id);
  INSERT INTO public.responder_location_state(report_id,version) VALUES (NEW.id,0);
  RETURN NEW;
END$$;
CREATE TRIGGER initialize_rescue_fences AFTER INSERT ON public.original_reports
  FOR EACH ROW EXECUTE FUNCTION public.initialize_rescue_fences();
INSERT INTO public.rescue_tracking_state(report_id) SELECT id FROM public.original_reports;
INSERT INTO public.reporter_location_state(report_id) SELECT id FROM public.original_reports ON CONFLICT DO NOTHING;
INSERT INTO public.responder_location_state(report_id,version) SELECT id,0 FROM public.original_reports ON CONFLICT DO NOTHING;

CREATE FUNCTION public.rescue_actor() RETURNS uuid LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT id FROM auth.users WHERE id=auth.uid() AND deleted_at IS NULL
$$;

CREATE FUNCTION public.read_rescue_tracking(p_report_id uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  actor uuid := public.rescue_actor();
  staff boolean := public.is_operator();
  owner_read boolean;
  assigned boolean;
  active boolean;
  grant_active boolean;
  context record;
  t timestamptz;
  i public.incidents;
  s public.rescue_tracking_state;
  v public.reporter_location_state;
  g public.rescue_victim_grants;
BEGIN
  SELECT r.created_by=actor AS is_owner,source,state,victim,access
    INTO context
    FROM public.original_reports r JOIN public.incidents source ON source.id=r.incident_id
    JOIN auth.users report_owner ON report_owner.id=r.created_by AND report_owner.deleted_at IS NULL
    LEFT JOIN public.rescue_tracking_state state ON state.report_id=r.id
    LEFT JOIN public.reporter_location_state victim ON victim.report_id=r.id
    LEFT JOIN public.rescue_victim_grants access ON access.report_id=r.id
    WHERE r.id=p_report_id;
  IF actor IS NULL OR NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  t := clock_timestamp();
  owner_read:=context.is_owner; i:=context.source; s:=context.state; v:=context.victim; g:=context.access;
  active := i.status='active' AND i.verification_status<>'rejected';
  assigned := active AND coalesce(s.responder_id=actor,false);
  IF NOT (owner_read OR staff OR assigned) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  grant_active := coalesce(active AND g.responder_id=s.responder_id AND g.assignment_revision=s.assignment_revision
    AND g.location_version=v.version AND g.session_id=v.session_id AND v.version>coalesce(s.closed_victim_version,0)
    AND v.latitude IS NOT NULL AND (v.expires_at IS NULL OR v.expires_at>t) AND g.expires_at>t,false);
  RETURN jsonb_build_object('reportId',p_report_id,'active',active,
    'assignmentRevision',coalesce(s.assignment_revision,0),'controlVersion',coalesce(s.control_version,0),
    'sessionVersion',public.responder_location_version(s.session_version,s.expires_at,t),
    'assignment',CASE WHEN active AND s.responder_id IS NOT NULL THEN jsonb_build_object(
      'responderId',s.responder_id,'teamName',s.team_name,'status',s.status,'assignedAt',s.assigned_at) END,
    'teamPoint',CASE WHEN active AND s.expires_at>t THEN jsonb_build_object(
      'sessionId',CASE WHEN assigned THEN s.session_id END,'latitude',s.latitude,'longitude',s.longitude,
      'accuracy',s.accuracy,'startedAt',s.started_at,'expiresAt',s.expires_at,'capturedAt',s.captured_at,'receivedAt',s.received_at) END,
    'victimPoint',CASE WHEN active AND (owner_read OR staff OR grant_active) AND v.latitude IS NOT NULL
      AND v.version>coalesce(s.closed_victim_version,0) AND (v.expires_at IS NULL OR v.expires_at>t) THEN jsonb_build_object(
      'sessionId',CASE WHEN owner_read THEN v.session_id END,'latitude',v.latitude,'longitude',v.longitude,
      'accuracy',v.accuracy,'startedAt',v.started_at,'expiresAt',CASE WHEN owner_read OR staff
        THEN coalesce(v.expires_at,t+interval '15 minutes') ELSE least(g.expires_at,v.expires_at) END,
      'capturedAt',v.captured_at,'receivedAt',v.received_at) END,
    'destination',CASE WHEN active AND i.location_verified THEN jsonb_build_object(
      'label',i.reported_location,'latitude',i.latitude,'longitude',i.longitude) END,
    'victimAccess',jsonb_build_object('allowed',grant_active,'expiresAt',CASE WHEN grant_active THEN g.expires_at END,
      'canAllow',coalesce(owner_read AND active AND s.responder_id IS NOT NULL AND v.session_id IS NOT NULL
        AND v.latitude IS NOT NULL AND (v.expires_at IS NULL OR v.expires_at>t)
        AND v.version>greatest(s.closed_victim_version,s.consumed_victim_version),false)),
    'permissions',jsonb_build_object('canAssign',active AND staff,'canPublish',assigned,
      'canGrant',active AND owner_read AND s.responder_id IS NOT NULL));
END$$;

CREATE FUNCTION public.list_my_rescue_assignments() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF public.rescue_actor() IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('reportId',task.report_id,'title',task.title,
      'teamName',task.team_name,'status',task.status) ORDER BY task.assigned_at DESC,task.report_id),'[]'::jsonb)
    -- The ordinary incident title can contain the first line of the victim's original report.
    FROM (SELECT s.report_id,coalesce(initcap(i.disaster_domain)||' rescue request','Rescue request') AS title,
      s.team_name,s.status,s.assigned_at FROM public.rescue_tracking_state s
      JOIN public.original_reports r ON r.id=s.report_id JOIN public.incidents i ON i.id=r.incident_id
      JOIN auth.users report_owner ON report_owner.id=r.created_by AND report_owner.deleted_at IS NULL
      WHERE s.responder_id=auth.uid() AND i.status='active' AND i.verification_status<>'rejected'
      ORDER BY s.assigned_at DESC,s.report_id LIMIT 100) task);
END$$;

-- 013 and incident close/relink serialize on the incident. For consent operations lock the
-- preallocated 010 row itself. The immutable original report can be read without a row lock.
CREATE FUNCTION public.lock_rescue_report(p_report_id uuid,p_permission text) RETURNS public.incidents
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE
  i public.incidents;
  owner_id uuid;
  team_id uuid;
  actor uuid := public.rescue_actor();
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  SELECT source.* INTO i FROM public.original_reports r JOIN public.incidents source ON source.id=r.incident_id
    WHERE r.id=p_report_id AND (r.created_by=actor OR public.is_operator() OR EXISTS (
      SELECT 1 FROM public.rescue_tracking_state s WHERE s.report_id=r.id AND s.responder_id=actor))
    FOR UPDATE OF source;
  IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  SELECT r.created_by INTO owner_id FROM public.original_reports r
    JOIN auth.users u ON u.id=r.created_by AND u.deleted_at IS NULL WHERE r.id=p_report_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  SELECT responder_id INTO team_id FROM public.rescue_tracking_state WHERE report_id=p_report_id FOR UPDATE;
  IF public.rescue_actor() IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF NOT (CASE p_permission WHEN 'assign' THEN public.is_operator() WHEN 'grant' THEN owner_id=actor
    WHEN 'status' THEN public.is_operator() OR team_id IS NOT DISTINCT FROM actor
    WHEN 'publish' THEN team_id IS NOT DISTINCT FROM actor ELSE false END)
    THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  RETURN i;
END$$;

-- Applies to reassignment (even to the same person), revocation, closure, and Auth account deletion.
CREATE FUNCTION public.reset_rescue_assignment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  NEW.assignment_revision := OLD.assignment_revision+1;
  NEW.session_version := OLD.session_version + CASE WHEN OLD.session_id IS NOT NULL THEN 1 ELSE 0 END;
  NEW.session_id:=NULL; NEW.started_at:=NULL; NEW.expires_at:=NULL; NEW.captured_at:=NULL; NEW.received_at:=NULL;
  NEW.latitude:=NULL; NEW.longitude:=NULL; NEW.accuracy:=NULL;
  NEW.consumed_victim_version:=0;
  IF NEW.responder_id IS NULL THEN NEW.team_name:=NULL; NEW.status:=NULL; NEW.assigned_at:=NULL; END IF;
  DELETE FROM public.rescue_victim_grants WHERE report_id=OLD.report_id;
  RETURN NEW;
END$$;
CREATE TRIGGER reset_rescue_assignment BEFORE UPDATE OF responder_id ON public.rescue_tracking_state
  FOR EACH ROW EXECUTE FUNCTION public.reset_rescue_assignment();

CREATE FUNCTION public.end_soft_deleted_rescue_assignments() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  UPDATE public.rescue_tracking_state s SET responder_id=NULL WHERE s.responder_id IS NOT NULL AND
    (s.responder_id=NEW.id OR EXISTS (SELECT 1 FROM public.original_reports r WHERE r.id=s.report_id AND r.created_by=NEW.id));
  RETURN NEW;
END$$;
CREATE TRIGGER end_soft_deleted_rescue_assignments AFTER UPDATE OF deleted_at ON auth.users
  FOR EACH ROW WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
  EXECUTE FUNCTION public.end_soft_deleted_rescue_assignments();

CREATE FUNCTION public.change_rescue_assignment(p_report_id uuid,p_assignment_revision bigint,p_action text,
  p_email text DEFAULT NULL,p_team_name text DEFAULT NULL,p_confirmed boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  i public.incidents;
  s public.rescue_tracking_state;
  account uuid;
BEGIN
  IF public.rescue_actor() IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  PERFORM public.assert_operator();
  IF p_action='assign' THEN
    -- Lock the Auth account before the tracking row, matching ON DELETE SET NULL.
    -- Some identity providers can supply the same email. An ambiguous lookup fails closed.
    BEGIN
      SELECT u.id INTO STRICT account FROM auth.users u WHERE lower(u.email)=lower(btrim(p_email))
        AND u.email_confirmed_at IS NOT NULL AND u.deleted_at IS NULL FOR SHARE OF u;
    EXCEPTION WHEN no_data_found OR too_many_rows THEN RAISE EXCEPTION 'ACCOUNT_NOT_ELIGIBLE';
    END;
  END IF;
  i := public.lock_rescue_report(p_report_id,'assign');
  IF i.status<>'active' OR i.verification_status='rejected' THEN RAISE EXCEPTION 'INACTIVE_REPORT'; END IF;
  SELECT * INTO STRICT s FROM public.rescue_tracking_state WHERE report_id=p_report_id;
  IF p_assignment_revision IS DISTINCT FROM s.assignment_revision THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
  IF p_action='assign' THEN
    p_team_name := btrim(p_team_name);
    IF p_confirmed IS NOT TRUE OR p_team_name IS NULL OR length(p_team_name) NOT BETWEEN 1 AND 80
      OR p_team_name ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'INVALID_ASSIGNMENT'; END IF;
    IF EXISTS (SELECT 1 FROM public.original_reports WHERE id=p_report_id AND created_by=account)
      THEN RAISE EXCEPTION 'ACCOUNT_NOT_ELIGIBLE'; END IF;
    UPDATE public.rescue_tracking_state SET responder_id=account,team_name=p_team_name,status='on_the_way',
      assigned_at=clock_timestamp() WHERE report_id=p_report_id;
    -- Fence an outstanding first manual share as well as clearing an existing pin.
    UPDATE public.responder_location_state AS m SET version=public.responder_location_version(m.version,m.expires_at,clock_timestamp())+1,
      team_name=NULL,status=NULL,latitude=NULL,longitude=NULL,updated_at=NULL,expires_at=NULL WHERE m.report_id=p_report_id;
  ELSIF p_action='revoke' THEN
    UPDATE public.rescue_tracking_state SET responder_id=NULL WHERE report_id=p_report_id;
  ELSE RAISE EXCEPTION 'INVALID_ASSIGNMENT';
  END IF;
  RETURN public.read_rescue_tracking(p_report_id);
END$$;

CREATE FUNCTION public.guard_manual_rescue_location() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.rescue_tracking_state WHERE report_id=NEW.report_id AND responder_id IS NOT NULL)
    THEN RAISE EXCEPTION 'INVALID_ASSIGNMENT'; END IF;
  RETURN NEW;
END$$;
CREATE TRIGGER guard_manual_rescue_location BEFORE INSERT OR UPDATE ON public.responder_location_state
  FOR EACH ROW WHEN (NEW.team_name IS NOT NULL) EXECUTE FUNCTION public.guard_manual_rescue_location();

CREATE FUNCTION public.change_rescue_status(p_report_id uuid,p_assignment_revision bigint,p_control_version bigint,p_status text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  i public.incidents;
  s public.rescue_tracking_state;
BEGIN
  i := public.lock_rescue_report(p_report_id,'status');
  IF i.status<>'active' OR i.verification_status='rejected' THEN RAISE EXCEPTION 'INACTIVE_REPORT'; END IF;
  SELECT * INTO s FROM public.rescue_tracking_state WHERE report_id=p_report_id;
  IF p_assignment_revision IS DISTINCT FROM coalesce(s.assignment_revision,0)
    OR p_control_version IS DISTINCT FROM coalesce(s.control_version,0) THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
  IF s.responder_id IS NULL OR p_status IS NULL OR p_status NOT IN ('on_the_way','arrived')
    THEN RAISE EXCEPTION 'INVALID_ASSIGNMENT'; END IF;
  UPDATE public.rescue_tracking_state SET status=p_status,control_version=control_version+1 WHERE report_id=p_report_id;
  RETURN public.read_rescue_tracking(p_report_id);
END$$;

CREATE FUNCTION public.change_rescue_location(p_report_id uuid,p_assignment_revision bigint,p_session_id uuid,
  p_base_version bigint,p_action text,p_started_at timestamptz DEFAULT NULL,p_captured_at timestamptz DEFAULT NULL,
  p_latitude double precision DEFAULT NULL,p_longitude double precision DEFAULT NULL,p_accuracy double precision DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  i public.incidents;
  s public.rescue_tracking_state;
  t timestamptz;
  current_version bigint;
  live boolean;
BEGIN
  i := public.lock_rescue_report(p_report_id,'publish');
  IF i.status<>'active' OR i.verification_status='rejected' THEN RAISE EXCEPTION 'INACTIVE_REPORT'; END IF;
  SELECT * INTO STRICT s FROM public.rescue_tracking_state WHERE report_id=p_report_id;
  IF p_assignment_revision IS DISTINCT FROM s.assignment_revision THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
  IF p_base_version IS NULL OR p_base_version<0 OR p_session_id IS NULL OR p_action IS NULL
    OR p_action NOT IN ('start','update','stop') THEN RAISE EXCEPTION 'SHARE_CHANGED'; END IF;
  t := clock_timestamp();
  current_version := public.responder_location_version(s.session_version,s.expires_at,t);
  live := coalesce(s.expires_at>t,false);
  IF p_action='stop' THEN
    -- A cancellation can beat its first fix. A late stop for another session is harmless.
    IF (live AND s.session_version-1=p_base_version AND s.session_id=p_session_id)
      OR (NOT live AND current_version=p_base_version) THEN
      UPDATE public.rescue_tracking_state SET session_version=current_version+1,session_id=NULL,started_at=NULL,
        expires_at=NULL,captured_at=NULL,received_at=NULL,latitude=NULL,longitude=NULL,accuracy=NULL WHERE report_id=p_report_id;
    END IF;
    RETURN public.read_rescue_tracking(p_report_id);
  END IF;
  IF p_action='start' AND live AND s.session_version-1=p_base_version AND s.session_id=p_session_id THEN
    RETURN public.read_rescue_tracking(p_report_id);
  END IF;
  IF p_captured_at IS NULL OR NOT isfinite(p_captured_at) OR p_captured_at NOT BETWEEN t-interval '60 seconds' AND t+interval '5 seconds'
    OR p_latitude IS NULL OR p_latitude NOT BETWEEN -90 AND 90 OR p_longitude IS NULL OR p_longitude NOT BETWEEN -180 AND 180
    OR p_accuracy IS NULL OR NOT (p_accuracy>=0 AND p_accuracy<'Infinity'::double precision) THEN RAISE EXCEPTION 'INVALID_FIX'; END IF;
  IF p_action='start' THEN
    IF live OR current_version<>p_base_version THEN RAISE EXCEPTION 'SHARE_CHANGED'; END IF;
    IF p_started_at IS NULL OR NOT isfinite(p_started_at) OR p_started_at>t+interval '5 seconds'
      OR p_started_at<=t-interval '15 minutes' OR p_captured_at<p_started_at-interval '1 second' THEN RAISE EXCEPTION 'SHARE_ENDED'; END IF;
    UPDATE public.rescue_tracking_state SET session_version=current_version+1,session_id=p_session_id,
      started_at=least(t,p_started_at),expires_at=least(t,p_started_at)+interval '15 minutes',
      captured_at=p_captured_at,received_at=t,latitude=p_latitude,longitude=p_longitude,accuracy=p_accuracy WHERE report_id=p_report_id;
  ELSE
    IF NOT live OR s.session_version-1<>p_base_version OR s.session_id IS DISTINCT FROM p_session_id THEN RAISE EXCEPTION 'SHARE_ENDED'; END IF;
    IF p_captured_at>s.captured_at THEN
      UPDATE public.rescue_tracking_state SET captured_at=p_captured_at,received_at=t,latitude=p_latitude,
        longitude=p_longitude,accuracy=p_accuracy WHERE report_id=p_report_id;
    END IF;
  END IF;
  RETURN public.read_rescue_tracking(p_report_id);
END$$;

CREATE FUNCTION public.change_rescue_victim_access(p_report_id uuid,p_assignment_revision bigint,p_allow boolean,
  p_location_version bigint DEFAULT NULL,p_session_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  i public.incidents;
  s public.rescue_tracking_state;
  v public.reporter_location_state;
  t timestamptz;
BEGIN
  i := public.lock_rescue_report(p_report_id,'grant');
  SELECT * INTO s FROM public.rescue_tracking_state WHERE report_id=p_report_id;
  SELECT * INTO STRICT v FROM public.reporter_location_state WHERE report_id=p_report_id FOR UPDATE;
  t := clock_timestamp();
  IF p_allow IS FALSE THEN
    -- Revoke takes precedence over any pending allow for the current 010 consent.
    DELETE FROM public.rescue_victim_grants WHERE report_id=p_report_id;
    UPDATE public.rescue_tracking_state SET consumed_victim_version=greatest(consumed_victim_version,v.version)
      WHERE report_id=p_report_id;
  ELSE
    IF i.status<>'active' OR i.verification_status='rejected' THEN RAISE EXCEPTION 'INACTIVE_REPORT'; END IF;
    IF p_assignment_revision IS DISTINCT FROM coalesce(s.assignment_revision,0) THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
    IF p_allow IS NULL OR s.responder_id IS NULL OR v.session_id IS NULL OR p_session_id IS DISTINCT FROM v.session_id
      OR p_location_version IS DISTINCT FROM v.version OR v.version<=s.closed_victim_version OR v.latitude IS NULL
      OR v.expires_at<=t THEN RAISE EXCEPTION 'INVALID_GRANT'; END IF;
    IF EXISTS (SELECT 1 FROM public.rescue_victim_grants g WHERE g.report_id=p_report_id AND g.responder_id=s.responder_id
      AND g.assignment_revision=p_assignment_revision AND g.location_version=p_location_version AND g.session_id=p_session_id
      AND g.expires_at>t) THEN RETURN public.read_rescue_tracking(p_report_id); END IF;
    IF p_location_version<=s.consumed_victim_version THEN RAISE EXCEPTION 'INVALID_GRANT'; END IF;
    INSERT INTO public.rescue_victim_grants(report_id,responder_id,assignment_revision,location_version,session_id,expires_at)
      VALUES(p_report_id,s.responder_id,s.assignment_revision,v.version,v.session_id,least(v.expires_at,t+interval '15 minutes'))
      ON CONFLICT(report_id) DO UPDATE SET responder_id=excluded.responder_id,assignment_revision=excluded.assignment_revision,
        location_version=excluded.location_version,session_id=excluded.session_id,expires_at=excluded.expires_at;
    UPDATE public.rescue_tracking_state SET consumed_victim_version=v.version WHERE report_id=p_report_id;
  END IF;
  RETURN public.read_rescue_tracking(p_report_id);
END$$;

CREATE FUNCTION public.end_rescue_victim_grant() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  DELETE FROM public.rescue_victim_grants WHERE report_id=NEW.report_id;
  RETURN NEW;
END$$;
CREATE TRIGGER end_rescue_victim_grant AFTER UPDATE OF version ON public.reporter_location_state
  FOR EACH ROW WHEN (OLD.version IS DISTINCT FROM NEW.version) EXECUTE FUNCTION public.end_rescue_victim_grant();

CREATE FUNCTION public.end_incident_rescue_tracking() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  source_id uuid;
  victim_version bigint;
BEGIN
  FOR source_id IN SELECT id FROM public.original_reports WHERE incident_id=NEW.id ORDER BY id LOOP
    SELECT version INTO STRICT victim_version FROM public.reporter_location_state WHERE report_id=source_id FOR UPDATE;
    UPDATE public.rescue_tracking_state SET responder_id=NULL,closed_victim_version=victim_version WHERE report_id=source_id;
  END LOOP;
  RETURN NEW;
END$$;
CREATE TRIGGER end_incident_rescue_tracking AFTER UPDATE OF status,verification_status,canonical_incident_id ON public.incidents
  FOR EACH ROW WHEN (OLD.canonical_incident_id IS DISTINCT FROM NEW.canonical_incident_id OR
    (OLD.status='active' AND OLD.verification_status<>'rejected' AND (NEW.status<>'active' OR NEW.verification_status='rejected')))
  EXECUTE FUNCTION public.end_incident_rescue_tracking();

-- Keep the worker API and the existing 013 cleanup; also erase bounded batches of expired new payloads.
ALTER FUNCTION public.erase_expired_responder_locations() RENAME TO erase_expired_manual_responder_locations;
REVOKE ALL ON FUNCTION public.erase_expired_manual_responder_locations() FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.erase_expired_responder_locations() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  PERFORM public.erase_expired_manual_responder_locations();
  WITH expired AS (SELECT report_id FROM public.rescue_tracking_state WHERE expires_at<=statement_timestamp()
    ORDER BY expires_at LIMIT 500 FOR UPDATE SKIP LOCKED)
  UPDATE public.rescue_tracking_state s SET session_version=session_version+1,session_id=NULL,started_at=NULL,expires_at=NULL,
    captured_at=NULL,received_at=NULL,latitude=NULL,longitude=NULL,accuracy=NULL FROM expired WHERE expired.report_id=s.report_id;
  WITH expired AS (SELECT report_id FROM public.rescue_victim_grants WHERE expires_at<=statement_timestamp()
    ORDER BY expires_at LIMIT 500 FOR UPDATE SKIP LOCKED)
  DELETE FROM public.rescue_victim_grants g USING expired WHERE expired.report_id=g.report_id;
END$$;
REVOKE ALL ON FUNCTION public.erase_expired_responder_locations() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.erase_expired_responder_locations() TO service_role;

REVOKE ALL ON FUNCTION public.lock_rescue_report(uuid,text),public.guard_manual_rescue_location(),
  public.initialize_rescue_fences(),public.rescue_actor(),public.end_soft_deleted_rescue_assignments(),
  public.end_incident_rescue_tracking(),public.reset_rescue_assignment(),public.end_rescue_victim_grant()
  FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.read_rescue_tracking(uuid),public.list_my_rescue_assignments(),
  public.change_rescue_assignment(uuid,bigint,text,text,text,boolean),public.change_rescue_status(uuid,bigint,bigint,text),
  public.change_rescue_location(uuid,bigint,uuid,bigint,text,timestamptz,timestamptz,double precision,double precision,double precision),
  public.change_rescue_victim_access(uuid,bigint,boolean,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.read_rescue_tracking(uuid),public.list_my_rescue_assignments(),
  public.change_rescue_assignment(uuid,bigint,text,text,text,boolean),public.change_rescue_status(uuid,bigint,bigint,text),
  public.change_rescue_location(uuid,bigint,uuid,bigint,text,timestamptz,timestamptz,double precision,double precision,double precision),
  public.change_rescue_victim_access(uuid,bigint,boolean,bigint,uuid) TO authenticated;

COMMIT;
