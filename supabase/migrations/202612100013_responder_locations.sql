BEGIN;

CREATE TABLE public.responder_location_state (
  report_id uuid PRIMARY KEY REFERENCES public.original_reports(id) ON DELETE CASCADE,
  version bigint NOT NULL,
  team_name text,
  status text CHECK (status IN ('on_the_way','arrived')),
  latitude double precision CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision CHECK (longitude BETWEEN -180 AND 180),
  updated_at timestamptz,
  expires_at timestamptz,
  CHECK (num_nonnulls(team_name,status,latitude,longitude,updated_at,expires_at) IN (0,6))
);
ALTER TABLE public.responder_location_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.responder_location_state FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX expired_responder_locations ON public.responder_location_state(expires_at) WHERE expires_at IS NOT NULL;

-- Expiry counts once, whether or not the cleanup worker has erased the row's payload yet.
CREATE FUNCTION public.responder_location_version(p_version bigint,p_expires_at timestamptz,p_now timestamptz)
RETURNS bigint LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
  SELECT coalesce(p_version,0) + CASE WHEN p_expires_at <= p_now THEN 1 ELSE 0 END
$$;
REVOKE ALL ON FUNCTION public.responder_location_version(bigint,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.read_responder_location(p_report_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  result jsonb;
BEGIN
  SELECT jsonb_build_object(
    'version',public.responder_location_version(s.version,s.expires_at,statement_timestamp()),
    'marker',CASE WHEN i.status='active' AND i.verification_status<>'rejected' AND s.expires_at>statement_timestamp()
      THEN jsonb_build_object('teamName',s.team_name,'status',s.status,'latitude',s.latitude,
        'longitude',s.longitude,'updatedAt',s.updated_at,'expiresAt',s.expires_at) END)
    INTO result
    FROM public.original_reports r JOIN public.incidents i ON i.id=r.incident_id
    LEFT JOIN public.responder_location_state s ON s.report_id=r.id
    WHERE r.id=p_report_id AND (r.created_by=auth.uid() OR public.is_operator());
  IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  RETURN result;
END$$;

CREATE FUNCTION public.change_responder_location(
  p_report_id uuid,p_version bigint,p_action text,p_team_name text DEFAULT NULL,p_status text DEFAULT NULL,
  p_latitude double precision DEFAULT NULL,p_longitude double precision DEFAULT NULL,p_confirmed boolean DEFAULT false
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  source_incident public.incidents;
  previous public.responder_location_state;
  next_state public.responder_location_state;
  t timestamptz;
BEGIN
  PERFORM public.assert_operator();
  -- This also serializes first writes against close/relink on a source with no state row yet.
  SELECT i.* INTO source_incident FROM public.original_reports r JOIN public.incidents i ON i.id=r.incident_id
    WHERE r.id=p_report_id FOR UPDATE OF i;
  IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF p_action IS NULL OR p_action NOT IN ('share','stop') THEN RAISE EXCEPTION 'INVALID_RESPONSE_LOCATION'; END IF;
  SELECT * INTO previous FROM public.responder_location_state WHERE report_id=p_report_id FOR UPDATE;
  t := clock_timestamp();
  IF p_version IS DISTINCT FROM public.responder_location_version(previous.version,previous.expires_at,t) THEN
    RAISE EXCEPTION 'VERSION_CONFLICT';
  END IF;
  next_state.report_id := p_report_id;
  next_state.version := p_version+1;
  IF p_action='share' THEN
    IF source_incident.status<>'active' OR source_incident.verification_status='rejected' THEN RAISE EXCEPTION 'INACTIVE_REPORT'; END IF;
    p_team_name := btrim(p_team_name);
    IF p_confirmed IS NOT TRUE OR p_team_name IS NULL OR length(p_team_name) NOT BETWEEN 1 AND 80 OR p_team_name ~ '[[:cntrl:]]'
      OR p_status IS NULL OR p_status NOT IN ('on_the_way','arrived')
      OR p_latitude IS NULL OR p_latitude NOT BETWEEN -90 AND 90 OR p_longitude IS NULL OR p_longitude NOT BETWEEN -180 AND 180 THEN
      RAISE EXCEPTION 'INVALID_RESPONSE_LOCATION';
    END IF;
    next_state.team_name := p_team_name;
    next_state.status := p_status;
    next_state.latitude := p_latitude;
    next_state.longitude := p_longitude;
    next_state.updated_at := t;
    next_state.expires_at := t+interval '30 minutes';
  END IF;
  INSERT INTO public.responder_location_state SELECT next_state.*
    ON CONFLICT(report_id) DO UPDATE SET version=excluded.version,team_name=excluded.team_name,status=excluded.status,
      latitude=excluded.latitude,longitude=excluded.longitude,updated_at=excluded.updated_at,expires_at=excluded.expires_at;
  PERFORM public.log_incident_event(source_incident.id,
    CASE WHEN p_action='share' THEN 'responder_location_shared' ELSE 'responder_location_stopped' END,NULL);
  RETURN public.read_responder_location(p_report_id);
END$$;

CREATE FUNCTION public.end_incident_responder_locations() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  -- The existing linked_incident_status trigger mirrors canonical status onto each linked original.
  -- Invalidate an outstanding editor version even if its first share hasn't arrived yet.
  INSERT INTO public.responder_location_state AS s (report_id,version)
    SELECT id,1 FROM public.original_reports WHERE incident_id=NEW.id
    ON CONFLICT(report_id) DO UPDATE SET version=public.responder_location_version(s.version,s.expires_at,clock_timestamp())+1,
      team_name=NULL,status=NULL,latitude=NULL,longitude=NULL,updated_at=NULL,expires_at=NULL;
  RETURN NEW;
END$$;
CREATE TRIGGER end_incident_responder_locations AFTER UPDATE OF status,verification_status,canonical_incident_id ON public.incidents
  FOR EACH ROW WHEN (OLD.canonical_incident_id IS DISTINCT FROM NEW.canonical_incident_id OR
    (OLD.status='active' AND OLD.verification_status<>'rejected' AND (NEW.status<>'active' OR NEW.verification_status='rejected')))
  EXECUTE FUNCTION public.end_incident_responder_locations();
REVOKE ALL ON FUNCTION public.end_incident_responder_locations() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.erase_expired_responder_locations() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  WITH expired AS (
    SELECT report_id FROM public.responder_location_state WHERE expires_at<=statement_timestamp()
      ORDER BY expires_at LIMIT 500 FOR UPDATE SKIP LOCKED
  )
  UPDATE public.responder_location_state s SET version=version+1,team_name=NULL,status=NULL,
    latitude=NULL,longitude=NULL,updated_at=NULL,expires_at=NULL FROM expired WHERE s.report_id=expired.report_id;
$$;
REVOKE ALL ON FUNCTION public.erase_expired_responder_locations() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.erase_expired_responder_locations() TO service_role;
REVOKE ALL ON FUNCTION public.read_responder_location(uuid),
  public.change_responder_location(uuid,bigint,text,text,text,double precision,double precision,boolean)
  FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.read_responder_location(uuid),
  public.change_responder_location(uuid,bigint,text,text,text,double precision,double precision,boolean) TO authenticated;

COMMIT;
