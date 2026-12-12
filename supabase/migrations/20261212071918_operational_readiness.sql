BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

CREATE TABLE public.worker_readiness (
  worker_id uuid PRIMARY KEY REFERENCES public.worker_pulses(worker_id) ON DELETE CASCADE,
  ai_limit integer CHECK(ai_limit BETWEEN 1 AND 25),
  rpm integer NOT NULL CHECK(rpm BETWEEN 1 AND 60),
  concurrency integer NOT NULL CHECK(concurrency BETWEEN 1 AND 4)
);
ALTER TABLE public.worker_readiness ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.worker_readiness FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.note_worker_readiness(p_worker uuid,p_configured boolean,p_ai_limit integer,p_rpm integer,p_concurrency integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM public.assert_service();
  PERFORM public.note_worker_pulse(p_worker,p_configured);
  INSERT INTO public.worker_readiness VALUES(p_worker,p_ai_limit,p_rpm,p_concurrency)
    ON CONFLICT(worker_id) DO UPDATE SET ai_limit=excluded.ai_limit,rpm=excluded.rpm,concurrency=excluded.concurrency;
END$$;
REVOKE ALL ON FUNCTION public.note_worker_readiness(uuid,boolean,integer,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.note_worker_readiness(uuid,boolean,integer,integer,integer) TO service_role;

CREATE TABLE public.service_observations (
  service text PRIMARY KEY CHECK(service IN ('provider','storage','weather')),
  checked_at timestamptz NOT NULL,
  successful boolean NOT NULL,
  code text NOT NULL CHECK(code IN ('OK','HTTP_ERROR','NETWORK_ERROR','INVALID_RESPONSE','TIMEOUT','RATE_LIMITED')),
  successes bigint NOT NULL DEFAULT 0,
  failures bigint NOT NULL DEFAULT 0
);
ALTER TABLE public.service_observations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.service_observations FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.note_service_observation(p_service text,p_success boolean,p_code text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM public.assert_service();
  IF p_service IS NULL OR p_service NOT IN ('provider','storage','weather') OR p_success IS NULL
    OR p_code IS NULL OR p_code NOT IN ('OK','HTTP_ERROR','NETWORK_ERROR','INVALID_RESPONSE','TIMEOUT','RATE_LIMITED')
    OR p_success<>(p_code='OK') THEN RAISE EXCEPTION 'INVALID_OBSERVATION'; END IF;
  INSERT INTO public.service_observations(service,checked_at,successful,code,successes,failures)
    VALUES(p_service,clock_timestamp(),p_success,p_code,p_success::integer,(NOT p_success)::integer)
  ON CONFLICT(service) DO UPDATE SET checked_at=excluded.checked_at,successful=excluded.successful,code=excluded.code,
    successes=service_observations.successes+excluded.successes,failures=service_observations.failures+excluded.failures;
END$$;
REVOKE ALL ON FUNCTION public.note_service_observation(text,boolean,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.note_service_observation(text,boolean,text) TO service_role;

CREATE INDEX processing_oldest_pending ON public.processing_jobs(created_at) WHERE state='pending';
CREATE INDEX processing_oldest_upload ON public.processing_jobs(created_at) WHERE state='waiting_upload';

ALTER FUNCTION public.processing_overview() RENAME TO processing_overview_base;
REVOKE ALL ON FUNCTION public.processing_overview_base() FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.processing_overview() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE overview jsonb; cap integer; configurations integer; workers integer; reserved integer; services jsonb;
BEGIN
  PERFORM public.assert_operator();
  overview:=public.processing_overview_base();
  SELECT min(r.ai_limit),count(DISTINCT r.ai_limit),count(*) INTO cap,configurations,workers
    FROM public.worker_readiness r JOIN public.worker_pulses p USING(worker_id)
    WHERE p.seen_at>=now()-interval '90 seconds' AND p.ai_configured;
  IF EXISTS(SELECT 1 FROM public.worker_pulses p LEFT JOIN public.worker_readiness r USING(worker_id)
    WHERE p.seen_at>=now()-interval '90 seconds' AND p.ai_configured AND r.ai_limit IS NULL) THEN cap:=NULL; END IF;
  reserved:=coalesce((overview->>'reservedCalls')::integer,0);
  SELECT jsonb_agg(jsonb_build_object('service',names.name,'checkedAt',s.checked_at,
    'status',CASE WHEN s.checked_at IS NULL OR s.checked_at<now()-interval '5 minutes' THEN 'unknown' WHEN s.successful THEN 'healthy' ELSE 'unavailable' END,
    'code',s.code,'successes',coalesce(s.successes,0),'failures',coalesce(s.failures,0)) ORDER BY names.name)
    INTO services FROM (VALUES('provider'),('storage'),('weather')) names(name)
    LEFT JOIN public.service_observations s ON s.service=names.name;
  RETURN overview||jsonb_build_object('readiness',jsonb_build_object(
    'budget',jsonb_build_object('limit',cap,'remaining',CASE WHEN cap IS NULL THEN NULL ELSE greatest(0,cap-reserved) END,
      'exhausted',CASE WHEN cap IS NULL THEN NULL ELSE reserved>=cap END,'consistent',configurations<=1 AND cap IS NOT NULL,'configuredWorkers',workers),
    'oldestPendingAt',(SELECT min(created_at) FROM public.processing_jobs WHERE state='pending'),
    'oldestWaitingUploadAt',(SELECT min(created_at) FROM public.processing_jobs WHERE state='waiting_upload'),
    'storage',public.media_storage_overview(),'services',services));
END$$;
REVOKE ALL ON FUNCTION public.processing_overview() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.processing_overview() TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
