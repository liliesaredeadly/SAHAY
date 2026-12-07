BEGIN;
ALTER TABLE public.original_reports
 ADD COLUMN language_region text CHECK (language_region IN ('AP','AR','AS','BR','CG','GA','GJ','HR','HP','JH','KA','KL','MP','MH','MN','ML','MZ','NL','OD','PB','RJ','SK','TN','TS','TR','UP','UK','WB','AN','CH','DH','DL','JK','LA','LD','PY')),
 ADD COLUMN regional_language text CHECK (regional_language ~ '^[a-z]{2,3}$'),
 ADD COLUMN translations jsonb;

CREATE FUNCTION public.submit_localized_report(p_text text,p_location text,p_channel text,p_idempotency_key uuid,p_region text,p_regional_language text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid:=auth.uid();v_report public.original_reports;v_incident uuid;v_count integer;v_role text;v_limit integer;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT role INTO v_role FROM public.profiles WHERE id=v_actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_report FROM public.original_reports WHERE created_by=v_actor AND idempotency_key=p_idempotency_key;
  IF FOUND THEN RETURN jsonb_build_object('report_id',v_report.id,'incident_id',v_report.incident_id); END IF;
  v_limit:=CASE WHEN v_role IN ('administrator','operator') THEN 1000 ELSE 20 END;
  IF p_text IS NULL OR length(p_text)>12000 OR length(p_location)>300 OR p_channel IS NULL OR p_channel NOT IN ('web','bulk','simulation') THEN RAISE EXCEPTION 'INVALID_INPUT'; END IF;
  p_text:=public.mask_pii(p_text);p_location:=public.mask_pii(p_location);
  INSERT INTO public.rate_limits(user_id,window_start,count) VALUES(v_actor,date_trunc('minute',now()),1)
    ON CONFLICT(user_id,window_start) DO UPDATE SET count=rate_limits.count+1 WHERE rate_limits.count<v_limit RETURNING count INTO v_count;
  IF v_count IS NULL THEN RAISE EXCEPTION 'RATE_LIMIT'; END IF;
  INSERT INTO public.incidents(created_by,title,reported_location) VALUES(v_actor,left(coalesce(nullif(trim(p_text),''),'Report awaiting assessment'),120),nullif(trim(p_location),'')) RETURNING id INTO v_incident;
  INSERT INTO public.original_reports(incident_id,created_by,original_text,reported_location,channel,idempotency_key,language_region,regional_language) VALUES(v_incident,v_actor,trim(p_text),nullif(trim(p_location),''),p_channel,p_idempotency_key,p_region,p_regional_language) RETURNING * INTO v_report;
  INSERT INTO public.processing_jobs(report_id) VALUES(v_report.id);
  PERFORM public.log_incident_event(v_incident,'report_received',NULL,jsonb_build_object('report_id',v_report.id));
  RETURN jsonb_build_object('report_id',v_report.id,'incident_id',v_incident);
END$$;

-- Both entry points share the same admission transaction and replay key.
CREATE OR REPLACE FUNCTION public.submit_report(p_text text,p_location text,p_channel text,p_idempotency_key uuid)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT public.submit_localized_report(p_text,p_location,p_channel,p_idempotency_key,NULL,NULL)
$$;
REVOKE ALL ON FUNCTION public.submit_localized_report(text,text,text,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.submit_localized_report(text,text,text,uuid,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.submit_reports(p_reports jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_item jsonb;v_ordinal bigint;v_index integer;v_result jsonb;v_accepted jsonb:='[]';v_errors jsonb:='[]';
BEGIN
  PERFORM public.assert_operator();
  IF p_reports IS NULL OR jsonb_typeof(p_reports) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'INVALID_BATCH'; END IF;
  IF jsonb_array_length(p_reports) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'INVALID_BATCH'; END IF;
  FOR v_item,v_ordinal IN SELECT value,ordinality FROM jsonb_array_elements(p_reports) WITH ORDINALITY LOOP
    v_index:=(v_ordinal-1)::integer;
    BEGIN
      IF jsonb_typeof(v_item) IS DISTINCT FROM 'object'
        OR jsonb_typeof(v_item->'index') IS DISTINCT FROM 'number'
        OR coalesce(v_item->>'index','')!~'^[0-9]+$'
        OR jsonb_typeof(v_item->'text') IS DISTINCT FROM 'string'
        OR nullif(trim(v_item->>'text'),'') IS NULL
        OR jsonb_typeof(v_item->'idempotency_key') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'INVALID_INPUT'; END IF;
      v_index:=(v_item->>'index')::integer;
      v_result:=public.submit_localized_report(v_item->>'text',NULL,'bulk',(v_item->>'idempotency_key')::uuid,v_item->>'region',v_item->>'regional_language');
      v_accepted:=v_accepted||jsonb_build_array(v_result);
    EXCEPTION WHEN OTHERS THEN
      v_errors:=v_errors||jsonb_build_array(jsonb_build_object('index',v_index,'error','Report could not be accepted. Check the submitted fields and intake limit.'));
    END;
  END LOOP;
  RETURN jsonb_build_object('accepted',v_accepted,'errors',v_errors);
END$$;

-- Only an accepted, fenced worker result inserts an assessment. Keep each bundle
-- on the individual source and write it in the same transaction as the extraction.
CREATE FUNCTION public.copy_report_translations() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 UPDATE public.original_reports SET translations=NEW.result->'translations' WHERE id=NEW.report_id;
 RETURN NEW;
END$$;
REVOKE ALL ON FUNCTION public.copy_report_translations() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER copy_report_translations AFTER INSERT ON public.ai_assessments
FOR EACH ROW EXECUTE FUNCTION public.copy_report_translations();
COMMIT;
