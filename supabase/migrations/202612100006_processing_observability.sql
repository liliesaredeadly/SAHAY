BEGIN;

-- The failed rows in the existing queue are the dead-letter queue. Retain their
-- report IDs and claim generations so a retry never creates a second source.
CREATE INDEX processing_failed_jobs ON public.processing_jobs(updated_at, id) WHERE state='failed';
CREATE INDEX assessments_by_time ON public.ai_assessments(created_at);
CREATE INDEX assessments_by_incident_time ON public.ai_assessments(incident_id,created_at DESC);
CREATE TABLE public.review_priority_samples (
  assessment_id uuid PRIMARY KEY REFERENCES public.ai_assessments(id) ON DELETE CASCADE,
  audit_id uuid NOT NULL REFERENCES public.incident_audit_logs(id) ON DELETE CASCADE,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  model_tier integer CHECK(model_tier BETWEEN 1 AND 4),
  reviewer_tier integer NOT NULL CHECK(reviewer_tier BETWEEN 1 AND 4)
);
CREATE INDEX priority_samples_recent ON public.review_priority_samples(recorded_at DESC);
ALTER TABLE public.review_priority_samples ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.review_priority_samples FROM PUBLIC,anon,authenticated;

-- Compare one model output with the first human-confirmed tier for that output.
-- Linked incident groups combine sources and have no single comparable input.
CREATE FUNCTION public.observe_confirmed_priority() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE assessment public.ai_assessments; human_tier integer; predicted integer;
BEGIN
  SELECT greatest(1,i.queue_rank) INTO human_tier FROM public.incidents i WHERE i.id=NEW.incident_id
    AND i.status='active' AND i.verification_status='confirmed' AND i.queue_rank<5 AND i.canonical_incident_id IS NULL
    AND NOT EXISTS(SELECT 1 FROM public.incidents child WHERE child.canonical_incident_id=i.id);
  IF NOT FOUND THEN RETURN NEW; END IF;
  SELECT * INTO assessment FROM public.ai_assessments WHERE incident_id=NEW.incident_id ORDER BY created_at DESC,id DESC LIMIT 1;
  IF NOT FOUND OR jsonb_typeof(assessment.result#>'{model_run,latencyMs}') IS DISTINCT FROM 'number' THEN RETURN NEW; END IF;
  SELECT min(CASE WHEN value IN ('U0','S0','U1','S1') THEN 1 WHEN value IN ('U2','S2') THEN 2
    WHEN value IN ('U3','S3') THEN 3 WHEN value IN ('U4','S4') THEN 4 END) INTO predicted
    FROM (SELECT assessment.result->>'severity' AS value UNION ALL
      SELECT n->>'urgency' FROM jsonb_array_elements(coalesce(assessment.result->'needs','[]')) n) facts;
  INSERT INTO public.review_priority_samples(assessment_id,audit_id,model_tier,reviewer_tier)
    VALUES(assessment.id,NEW.id,predicted,human_tier) ON CONFLICT(assessment_id) DO NOTHING;
  RETURN NEW;
END$$;
REVOKE ALL ON FUNCTION public.observe_confirmed_priority() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER observe_confirmed_priority AFTER INSERT ON public.incident_audit_logs FOR EACH ROW
  WHEN (NEW.action='confirm' AND NEW.actor_role IN ('operator','administrator')) EXECUTE FUNCTION public.observe_confirmed_priority();

-- Failure-only assessments carry no reading. Keep the previous reading intact.
CREATE OR REPLACE FUNCTION public.copy_report_translations() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF jsonb_typeof(NEW.result->'translations')='object' THEN
    UPDATE public.original_reports SET translations=NEW.result->'translations' WHERE id=NEW.report_id;
  END IF;
  RETURN NEW;
END$$;

CREATE TABLE public.processing_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_id uuid NOT NULL REFERENCES public.processing_jobs(id) ON DELETE CASCADE,
  event text NOT NULL CHECK (event IN ('queued','waiting_upload','claimed','reclaimed','requeued','completed','failed')),
  generation integer NOT NULL,
  run_attempt integer NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  admission_to_completion_ms bigint
);
CREATE INDEX processing_events_recent ON public.processing_events(recorded_at DESC);
CREATE INDEX processing_events_job ON public.processing_events(job_id, id DESC);
ALTER TABLE public.processing_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.processing_events FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.processing_events TO service_role;

CREATE FUNCTION public.record_processing_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE label text;
BEGIN
  IF TG_OP='UPDATE' AND NEW.state=OLD.state AND NEW.attempts=OLD.attempts THEN RETURN NEW; END IF;
  label:=CASE NEW.state
    WHEN 'pending' THEN CASE WHEN TG_OP='INSERT' THEN 'queued' ELSE 'requeued' END
    WHEN 'processing' THEN CASE WHEN TG_OP='UPDATE' AND OLD.state='processing' THEN 'reclaimed' ELSE 'claimed' END
    WHEN 'done' THEN 'completed' ELSE NEW.state END;
  INSERT INTO public.processing_events(job_id,event,generation,run_attempt,admission_to_completion_ms)
    VALUES(NEW.id,label,NEW.attempts,NEW.retry_count,
      CASE WHEN NEW.state='done' THEN greatest(0,round(extract(epoch FROM clock_timestamp()-NEW.created_at)*1000))::bigint END);
  RETURN NEW;
END$$;
REVOKE ALL ON FUNCTION public.record_processing_event() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER record_processing_event AFTER INSERT OR UPDATE OF state,attempts ON public.processing_jobs
  FOR EACH ROW EXECUTE FUNCTION public.record_processing_event();

CREATE TABLE public.worker_pulses (
  worker_id uuid PRIMARY KEY,
  seen_at timestamptz NOT NULL,
  ai_configured boolean NOT NULL
);
ALTER TABLE public.worker_pulses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.worker_pulses FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.note_worker_pulse(p_worker uuid,p_configured boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM public.assert_service();
  INSERT INTO public.worker_pulses VALUES(p_worker,clock_timestamp(),p_configured)
    ON CONFLICT(worker_id) DO UPDATE SET seen_at=excluded.seen_at,ai_configured=excluded.ai_configured;
  DELETE FROM public.worker_pulses WHERE seen_at < now()-interval '7 days';
END$$;
REVOKE ALL ON FUNCTION public.note_worker_pulse(uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.note_worker_pulse(uuid,boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.claim_processing_job(p_worker_id text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_report public.original_reports; v_job public.processing_jobs; v_media jsonb;
  failure constant text := 'Worker lease expired repeatedly. The original report is available for manual review.';
BEGIN
  PERFORM public.assert_service();
  IF nullif(trim(p_worker_id),'') IS NULL OR length(p_worker_id)>160 THEN RAISE EXCEPTION 'INVALID_WORKER'; END IF;
  SELECT r.* INTO v_report FROM public.original_reports r JOIN public.processing_jobs j ON j.report_id=r.id
    WHERE ((j.state='pending' AND j.available_at<=now()) OR (j.state='processing' AND j.lease_until<now()))
      AND NOT EXISTS(SELECT 1 FROM public.media_assets m WHERE m.report_id=r.id AND m.status='pending' AND m.uploaded_at IS NULL)
    ORDER BY j.available_at,j.created_at,j.id LIMIT 1 FOR UPDATE OF r SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO v_job FROM public.processing_jobs WHERE report_id=v_report.id FOR UPDATE;
  IF NOT ((v_job.state='pending' AND v_job.available_at<=now()) OR (v_job.state='processing' AND v_job.lease_until<now())) THEN RETURN NULL; END IF;
  IF v_job.state='processing' AND v_job.retry_count>=3 THEN
    UPDATE public.processing_jobs SET state='failed',last_error=failure,lease_until=NULL,worker_id=NULL,updated_at=now() WHERE id=v_job.id;
    UPDATE public.original_reports SET processing_status='failed',error=failure WHERE id=v_report.id;
    INSERT INTO public.ai_assessments(report_id,incident_id,job_id,attempt,error)
      VALUES(v_report.id,v_report.incident_id,v_job.id,v_job.attempts,failure);
    PERFORM public.log_incident_event(v_report.incident_id,'worker_lease_exhausted',NULL,jsonb_build_object('job_id',v_job.id,'attempt',v_job.attempts));
    RETURN NULL;
  END IF;
  UPDATE public.processing_jobs SET state='processing',attempts=attempts+1,retry_count=retry_count+1,worker_id=p_worker_id,
    lease_until=now()+interval '120 seconds',updated_at=now() WHERE id=v_job.id RETURNING * INTO v_job;
  UPDATE public.original_reports SET processing_status='processing',error=NULL WHERE id=v_report.id RETURNING * INTO v_report;
  SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.created_at),'[]') INTO v_media FROM public.media_assets m
    WHERE m.report_id=v_report.id AND m.uploaded_at IS NOT NULL AND m.status<>'rejected';
  RETURN to_jsonb(v_job)||jsonb_build_object('report',to_jsonb(v_report),'media',v_media);
END$$;

-- Explicit retries share the existing per-account intake budget. A duplicate
-- request while work is queued or in flight is an idempotent read.
CREATE OR REPLACE FUNCTION public.retry_report(p_report_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE report public.original_reports; limit_per_minute integer; admitted integer;
BEGIN
  SELECT * INTO report FROM public.original_reports WHERE id=p_report_id FOR UPDATE;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.can_read_report(p_report_id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF report.processing_status IN ('queued','processing') THEN RETURN to_jsonb(report); END IF;
  limit_per_minute:=CASE WHEN public.is_operator() THEN 1000 ELSE 20 END;
  INSERT INTO public.rate_limits(user_id,window_start,count) VALUES(auth.uid(),date_trunc('minute',now()),1)
    ON CONFLICT(user_id,window_start) DO UPDATE SET count=rate_limits.count+1 WHERE rate_limits.count<limit_per_minute RETURNING count INTO admitted;
  IF admitted IS NULL THEN RAISE EXCEPTION 'RATE_LIMIT'; END IF;
  UPDATE public.processing_jobs SET state=CASE WHEN EXISTS(SELECT 1 FROM public.media_assets WHERE report_id=p_report_id AND status='pending' AND uploaded_at IS NULL)
    THEN 'waiting_upload' ELSE 'pending' END,attempts=attempts+1,retry_count=0,available_at=now(),lease_until=NULL,worker_id=NULL,last_error=NULL,updated_at=now()
    WHERE report_id=p_report_id;
  UPDATE public.original_reports SET processing_status='queued',error=NULL WHERE id=p_report_id RETURNING * INTO report;
  PERFORM public.log_incident_event(report.incident_id,'report_requeued',NULL,jsonb_build_object('report_id',report.id));
  RETURN to_jsonb(report);
END$$;

CREATE FUNCTION public.requeue_failed_job(p_job_id uuid,p_generation integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE report public.original_reports; job public.processing_jobs;
BEGIN
  PERFORM public.assert_operator();
  SELECT r.* INTO report FROM public.original_reports r JOIN public.processing_jobs j ON j.report_id=r.id WHERE j.id=p_job_id FOR UPDATE OF r;
  IF NOT FOUND THEN RAISE EXCEPTION 'Record not found'; END IF;
  SELECT * INTO job FROM public.processing_jobs WHERE id=p_job_id FOR UPDATE;
  IF job.state<>'failed' OR job.attempts IS DISTINCT FROM p_generation THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
  PERFORM public.retry_report(report.id);
  PERFORM public.log_incident_event(report.incident_id,'operator_job_retry',NULL,jsonb_build_object('job_id',job.id,'previous_generation',job.attempts));
END$$;
REVOKE ALL ON FUNCTION public.requeue_failed_job(uuid,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.requeue_failed_job(uuid,integer) TO authenticated;

CREATE FUNCTION public.processing_overview() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE overview jsonb;
BEGIN
  PERFORM public.assert_operator();
  WITH queue AS (SELECT state,count(*) n FROM public.processing_jobs GROUP BY state),
  recent AS (
    SELECT count(*) FILTER (WHERE event='completed') completed,
      count(*) FILTER (WHERE event='failed') failed,
      count(*) FILTER (WHERE event='reclaimed') reclaimed,
      count(*) FILTER (WHERE event='completed' AND run_attempt>1) recovered,
      count(*) FILTER (WHERE event IN ('completed','failed') AND run_attempt>1) recovery_sample,
      percentile_disc(0.95) WITHIN GROUP (ORDER BY admission_to_completion_ms)
        FILTER (WHERE event='completed') latency
    FROM public.processing_events WHERE recorded_at>=now()-interval '24 hours'
  ), models AS (
    SELECT count(*) analyses,
      percentile_disc(0.95) WITHIN GROUP (ORDER BY
        CASE WHEN jsonb_typeof(a.result#>'{model_run,latencyMs}')='number'
        THEN round((a.result#>>'{model_run,latencyMs}')::numeric) END) inference_ms,
      count(*) FILTER (WHERE a.error IS NOT NULL OR coalesce(a.result->'flags','[]') ?| ARRAY['ai_failed','ai_unconfigured','invalid_model_output','ai_budget_reached']) fallback
    FROM public.ai_assessments a WHERE a.created_at>=now()-interval '24 hours'
  ), reviews AS (
    SELECT count(*) n,count(*) FILTER(WHERE model_tier=reviewer_tier) agreed,
      count(*) FILTER(WHERE reviewer_tier=1) critical,count(*) FILTER(WHERE reviewer_tier=1 AND model_tier IS DISTINCT FROM 1) missed,
      count(*) FILTER(WHERE reviewer_tier<>1 AND model_tier=1) escalated
    FROM public.review_priority_samples WHERE recorded_at>=now()-interval '24 hours'
  ), workers AS (
    SELECT max(seen_at) seen_at, count(*) FILTER(WHERE seen_at >= now()-interval '90 seconds') alive,
      count(*) FILTER(WHERE seen_at >= now()-interval '90 seconds' AND ai_configured) ai_ready
    FROM public.worker_pulses
  )
  SELECT jsonb_build_object('observedAt',now(),'queue',coalesce((SELECT jsonb_object_agg(state,n) FROM queue),'{}'),
    'completed',recent.completed,'failed',recent.failed,'reclaimed',recent.reclaimed,'recovered',recent.recovered,
    'recoverySample',recent.recovery_sample,'p95Millis',recent.latency,'assessments',models.analyses,'fallbacks',models.fallback,
    'inferenceP95Millis',models.inference_ms,'lastPulse',workers.seen_at,'workers',workers.alive,'configuredWorkers',workers.ai_ready,
    'reviewed',reviews.n,'agreed',reviews.agreed,'reviewedCritical',reviews.critical,'missedCritical',reviews.missed,'falseEscalations',reviews.escalated,
    'reservedCalls',coalesce((SELECT count FROM public.ai_usage WHERE id='global'),0),
    'deadLetters',coalesce((SELECT jsonb_agg(item ORDER BY updated_at,id) FROM (
      SELECT j.updated_at,j.id,jsonb_build_object('id',j.id,'incidentId',r.incident_id,'generation',j.attempts,'runAttempt',j.retry_count,'updatedAt',j.updated_at) item
      FROM public.processing_jobs j JOIN public.original_reports r ON r.id=j.report_id
      WHERE j.state='failed' ORDER BY j.updated_at,j.id LIMIT 20) oldest),'[]'),
    'events',coalesce((SELECT jsonb_agg(item ORDER BY event_id DESC) FROM (
      SELECT id event_id,jsonb_build_object('id',id,'jobId',job_id,'event',event,'generation',generation,'at',recorded_at) item
      FROM public.processing_events ORDER BY id DESC LIMIT 20) latest),'[]'))
    INTO overview FROM recent,models,reviews,workers;
  RETURN overview;
END$$;
REVOKE ALL ON FUNCTION public.processing_overview() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.processing_overview() TO authenticated;
COMMIT;
