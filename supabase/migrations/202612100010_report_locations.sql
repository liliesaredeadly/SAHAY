BEGIN;

-- One private fix per original report. No history, joins into public feeds or realtime publication.
CREATE TABLE public.reporter_location_state (
  report_id uuid PRIMARY KEY REFERENCES public.original_reports(id) ON DELETE CASCADE,
  version bigint NOT NULL DEFAULT 0,
  session_id uuid,
  mode text CHECK (mode IN ('once','live')),
  started_at timestamptz,
  expires_at timestamptz,
  captured_at timestamptz,
  received_at timestamptz,
  latitude double precision CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision CHECK (longitude BETWEEN -180 AND 180),
  accuracy double precision CHECK (accuracy >= 0 AND accuracy < 'Infinity'::double precision)
);
ALTER TABLE public.reporter_location_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.reporter_location_state FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.read_report_location(p_report_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  owner_read boolean;
  s public.reporter_location_state;
BEGIN
  SELECT created_by=auth.uid() INTO owner_read FROM public.original_reports WHERE id=p_report_id;
  IF auth.uid() IS NULL OR NOT FOUND OR (NOT owner_read AND NOT public.is_operator()) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  SELECT * INTO s FROM public.reporter_location_state WHERE report_id=p_report_id;
  IF s.mode IS NULL OR s.expires_at <= statement_timestamp() THEN
    RETURN jsonb_build_object('version',coalesce(s.version,0),'marker',NULL);
  END IF;
  RETURN jsonb_build_object('version',s.version,'marker',jsonb_build_object(
    'sessionId',CASE WHEN owner_read THEN s.session_id END,'mode',s.mode,
    'startedAt',s.started_at,'expiresAt',s.expires_at,'capturedAt',s.captured_at,
    'receivedAt',s.received_at,'latitude',s.latitude,'longitude',s.longitude,'accuracy',s.accuracy));
END$$;

CREATE FUNCTION public.change_report_location(
  p_report_id uuid, p_session_id uuid, p_base_version bigint, p_action text,
  p_started_at timestamptz DEFAULT NULL, p_captured_at timestamptz DEFAULT NULL,
  p_latitude double precision DEFAULT NULL, p_longitude double precision DEFAULT NULL,
  p_accuracy double precision DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  s public.reporter_location_state;
  t timestamptz;
  active boolean;
BEGIN
  -- Serialize the very first share and a cancellation that arrives before its first upload.
  PERFORM 1 FROM public.original_reports WHERE id=p_report_id AND created_by=auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF p_session_id IS NULL OR p_base_version IS NULL OR p_base_version<0 OR p_action IS NULL
    OR p_action NOT IN ('once','live','update','stop') THEN RAISE EXCEPTION 'INVALID_SHARE'; END IF;
  INSERT INTO public.reporter_location_state(report_id) VALUES (p_report_id) ON CONFLICT DO NOTHING;
  SELECT * INTO STRICT s FROM public.reporter_location_state WHERE report_id=p_report_id;
  t := clock_timestamp();
  active := s.mode IS NOT NULL AND (s.expires_at IS NULL OR s.expires_at>t);
  IF p_action='stop' THEN
    IF (s.version=p_base_version+1 AND s.session_id=p_session_id)
      OR (s.version=p_base_version AND NOT active) THEN
      UPDATE public.reporter_location_state SET version=version+1,session_id=NULL,mode=NULL,
        started_at=NULL,expires_at=NULL,captured_at=NULL,received_at=NULL,latitude=NULL,longitude=NULL,accuracy=NULL
      WHERE report_id=p_report_id;
    END IF;
    RETURN public.read_report_location(p_report_id);
  END IF;

  IF p_captured_at IS NULL OR NOT isfinite(p_captured_at) OR p_captured_at>t+interval '5 seconds'
    OR p_captured_at<t-interval '60 seconds'
    OR p_latitude IS NULL OR p_latitude NOT BETWEEN -90 AND 90
    OR p_longitude IS NULL OR p_longitude NOT BETWEEN -180 AND 180
    OR p_accuracy IS NULL OR NOT (p_accuracy>=0 AND p_accuracy<'Infinity'::double precision)
    THEN RAISE EXCEPTION 'INVALID_FIX'; END IF;
  IF p_action='update' THEN
    IF NOT active OR s.mode<>'live' OR s.session_id IS DISTINCT FROM p_session_id
      OR s.version<>p_base_version+1 THEN RAISE EXCEPTION 'SHARE_ENDED'; END IF;
    IF p_captured_at>s.captured_at THEN
      UPDATE public.reporter_location_state SET captured_at=p_captured_at,received_at=t,
        latitude=p_latitude,longitude=p_longitude,accuracy=p_accuracy WHERE report_id=p_report_id;
    END IF;
  ELSE
    -- A retry of the first delivery never renews consent or rewrites the recorded fix.
    IF active AND s.version=p_base_version+1 AND s.session_id=p_session_id AND s.mode=p_action THEN
      RETURN public.read_report_location(p_report_id);
    END IF;
    IF active OR s.version<>p_base_version THEN RAISE EXCEPTION 'SHARE_CHANGED'; END IF;
    IF p_started_at IS NULL OR NOT isfinite(p_started_at) OR p_started_at>t+interval '5 seconds'
      OR p_started_at+interval '15 minutes'<=t OR p_captured_at<p_started_at-interval '1 second'
      THEN RAISE EXCEPTION 'SHARE_ENDED'; END IF;
    UPDATE public.reporter_location_state SET version=version+1,session_id=p_session_id,mode=p_action,
      started_at=least(t,p_started_at),expires_at=CASE WHEN p_action='live' THEN least(t,p_started_at)+interval '15 minutes' END,
      captured_at=p_captured_at,received_at=t,latitude=p_latitude,longitude=p_longitude,accuracy=p_accuracy
    WHERE report_id=p_report_id;
  END IF;
  RETURN public.read_report_location(p_report_id);
END$$;

REVOKE ALL ON FUNCTION public.read_report_location(uuid),
  public.change_report_location(uuid,uuid,bigint,text,timestamptz,timestamptz,double precision,double precision,double precision)
  FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.read_report_location(uuid),
  public.change_report_location(uuid,uuid,bigint,text,timestamptz,timestamptz,double precision,double precision,double precision)
  TO authenticated;
CREATE INDEX expired_reporter_fixes ON public.reporter_location_state(expires_at)
WHERE mode='live' AND latitude IS NOT NULL;
CREATE FUNCTION public.erase_expired_reporter_fixes() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  WITH expired AS (
    SELECT report_id FROM public.reporter_location_state WHERE mode='live' AND latitude IS NOT NULL
      AND expires_at<=statement_timestamp() ORDER BY expires_at LIMIT 500 FOR UPDATE SKIP LOCKED
  )
  UPDATE public.reporter_location_state s SET latitude=NULL,longitude=NULL,accuracy=NULL,captured_at=NULL,received_at=NULL
  FROM expired e WHERE s.report_id=e.report_id;
$$;
REVOKE ALL ON FUNCTION public.erase_expired_reporter_fixes() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.erase_expired_reporter_fixes() TO service_role;
COMMIT;
