BEGIN;

ALTER TABLE public.original_reports DROP CONSTRAINT original_reports_channel_check;
ALTER TABLE public.original_reports ADD CHECK(channel IN ('web','bulk','simulation','sms','hotspot'));
ALTER TABLE public.original_reports ADD COLUMN sms_receipt_reserved_at timestamptz;

-- All admissions take the same owner lock, consume the same quota and use the same replay key.
CREATE FUNCTION public.admit_owned_report(p_owner uuid,p_key uuid,p_channel text,p_text text,p_location text,p_region text,p_language text,p_pending_count integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_report public.original_reports;
  v_incident uuid;
  v_count integer;
  v_role text;
  v_limit integer;
BEGIN
  SELECT role INTO v_role FROM public.profiles WHERE id=p_owner FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  SELECT * INTO v_report FROM public.original_reports WHERE created_by=p_owner AND idempotency_key=p_key;
  IF FOUND THEN RETURN jsonb_build_object('report_id',v_report.id,'incident_id',v_report.incident_id); END IF;
  IF p_text IS NULL OR length(p_text)>12000 OR length(p_location)>300 THEN RAISE EXCEPTION 'INVALID_INPUT'; END IF;
  v_limit:=CASE WHEN v_role IN ('administrator','operator') THEN 1000 ELSE 20 END;
  p_text:=public.mask_pii(p_text);
  p_location:=public.mask_pii(p_location);
  INSERT INTO public.rate_limits(user_id,window_start,count) VALUES(p_owner,date_trunc('minute',now()),1)
    ON CONFLICT(user_id,window_start) DO UPDATE SET count=rate_limits.count+1 WHERE rate_limits.count<v_limit RETURNING count INTO v_count;
  IF v_count IS NULL THEN RAISE EXCEPTION 'RATE_LIMIT'; END IF;
  INSERT INTO public.incidents(created_by,title,reported_location)
    VALUES(p_owner,left(coalesce(nullif(trim(p_text),''),CASE WHEN p_pending_count>0 THEN 'Media report awaiting upload' ELSE 'Report awaiting assessment' END),120),nullif(trim(p_location),'')) RETURNING id INTO v_incident;
  INSERT INTO public.original_reports(incident_id,created_by,original_text,reported_location,channel,idempotency_key,language_region,regional_language)
    VALUES(v_incident,p_owner,trim(p_text),nullif(trim(p_location),''),p_channel,p_key,p_region,p_language) RETURNING * INTO v_report;
  INSERT INTO public.processing_jobs(report_id) VALUES(v_report.id);
  PERFORM public.log_incident_event(v_incident,'report_received',NULL,jsonb_build_object('report_id',v_report.id,'channel',p_channel,'pending_attachment_count',p_pending_count));
  RETURN jsonb_build_object('report_id',v_report.id,'incident_id',v_incident);
END $$;
REVOKE ALL ON FUNCTION public.admit_owned_report(uuid,uuid,text,text,text,text,text,integer) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.submit_localized_report(p_text text,p_location text,p_channel text,p_idempotency_key uuid,p_region text,p_regional_language text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_channel IS NULL OR p_channel NOT IN ('web','bulk','simulation') THEN RAISE EXCEPTION 'INVALID_INPUT'; END IF;
  RETURN public.admit_owned_report(auth.uid(),p_idempotency_key,p_channel,p_text,p_location,p_region,p_regional_language,0);
END $$;

CREATE FUNCTION public.submit_delivery_report(p_owner uuid,p_key uuid,p_channel text,p_text text,p_location text,p_region text,p_language text,p_pending_count integer,p_request_sms_receipt boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_receipt jsonb; v_reply boolean:=false;
BEGIN
  PERFORM public.assert_service();
  IF p_channel='walkup' THEN
    PERFORM 1 FROM public.profiles WHERE id=p_owner AND role='citizen' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN_STATION_ACCOUNT'; END IF;
    p_channel:='hotspot';
  END IF;
  IF p_channel IS NULL OR p_channel NOT IN ('sms','hotspot') OR p_key IS NULL OR p_pending_count IS NULL OR p_pending_count NOT BETWEEN 0 AND 4 THEN RAISE EXCEPTION 'INVALID_INPUT'; END IF;
  v_receipt:=public.admit_owned_report(p_owner,p_key,p_channel,p_text,p_location,p_region,p_language,p_pending_count);
  IF p_channel='sms' AND p_request_sms_receipt THEN
    UPDATE public.original_reports SET sms_receipt_reserved_at=now()
      WHERE id=(v_receipt->>'report_id')::uuid AND sms_receipt_reserved_at IS NULL;
    v_reply:=FOUND;
  END IF;
  RETURN v_receipt || jsonb_build_object('reply',v_reply);
END $$;
REVOKE ALL ON FUNCTION public.submit_delivery_report(uuid,uuid,text,text,text,text,text,integer,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.submit_delivery_report(uuid,uuid,text,text,text,text,text,integer,boolean) TO service_role;

COMMIT;
