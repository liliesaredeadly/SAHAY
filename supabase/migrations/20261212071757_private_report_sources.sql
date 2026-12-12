BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';

-- Exact received source is separate from the existing masked operational view.
-- Historical masked rows are deliberately not presented as recovered originals.
CREATE TABLE public.private_report_sources (
  report_id uuid PRIMARY KEY REFERENCES public.original_reports(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES public.profiles(id),
  text text NOT NULL CHECK(length(text)<=12000),
  reported_location text CHECK(length(reported_location)<=300),
  language_region text,
  regional_language text,
  source_class text NOT NULL CHECK(source_class IN ('report','bulk','simulation')),
  fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
  version integer NOT NULL DEFAULT 1 CHECK(version=1),
  captured_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.private_media_sources (
  media_id uuid PRIMARY KEY REFERENCES public.media_assets(id) ON DELETE CASCADE,
  report_id uuid NOT NULL REFERENCES public.original_reports(id) ON DELETE CASCADE,
  filename text NOT NULL CHECK(length(filename) BETWEEN 1 AND 255),
  kind text NOT NULL,
  mime text NOT NULL,
  bytes bigint NOT NULL,
  captured_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX private_report_sources_owner ON public.private_report_sources(owner_id);
CREATE INDEX private_media_sources_report ON public.private_media_sources(report_id);
ALTER TABLE public.private_report_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.private_media_sources ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.private_report_sources,public.private_media_sources FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.keep_private_source() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN RAISE EXCEPTION 'IMMUTABLE_PRIVATE_SOURCE'; END$$;
CREATE TRIGGER private_report_source_immutable BEFORE UPDATE ON public.private_report_sources FOR EACH ROW EXECUTE FUNCTION public.keep_private_source();
CREATE TRIGGER private_media_source_immutable BEFORE UPDATE ON public.private_media_sources FOR EACH ROW EXECUTE FUNCTION public.keep_private_source();

CREATE OR REPLACE FUNCTION public.admit_owned_report(p_owner uuid,p_key uuid,p_channel text,p_text text,p_location text,p_region text,p_language text,p_pending_count integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE report public.original_reports; source public.private_report_sources; incident uuid; admitted integer; actor_role text;
  limit_per_minute integer; source_class text; fingerprint text; exact_text text:=p_text; exact_location text:=p_location;
BEGIN
  SELECT role INTO actor_role FROM public.profiles WHERE id=p_owner FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_key IS NULL OR p_text IS NULL OR length(p_text)>12000 OR length(p_location)>300
    OR p_channel IS NULL OR p_channel NOT IN ('web','bulk','simulation','sms','hotspot') THEN RAISE EXCEPTION 'INVALID_INPUT'; END IF;
  source_class:=CASE WHEN p_channel IN ('bulk','simulation') THEN p_channel ELSE 'report' END;
  -- Transport and pending attachment count describe delivery, not a new source.
  fingerprint:=encode(sha256(convert_to(jsonb_build_array(p_text,p_location,p_region,p_language,source_class)::text,'UTF8')),'hex');
  SELECT * INTO report FROM public.original_reports WHERE created_by=p_owner AND idempotency_key=p_key;
  IF FOUND THEN
    SELECT * INTO source FROM public.private_report_sources WHERE report_id=report.id;
    IF NOT FOUND THEN RAISE EXCEPTION 'SOURCE_REPLAY_UNVERIFIABLE'; END IF;
    IF source.fingerprint IS DISTINCT FROM fingerprint THEN RAISE EXCEPTION 'SUBMISSION_KEY_CONFLICT'; END IF;
    RETURN jsonb_build_object('report_id',report.id,'incident_id',report.incident_id);
  END IF;
  limit_per_minute:=CASE WHEN actor_role IN ('administrator','operator') THEN 1000 ELSE 20 END;
  INSERT INTO public.rate_limits(user_id,window_start,count) VALUES(p_owner,date_trunc('minute',now()),1)
    ON CONFLICT(user_id,window_start) DO UPDATE SET count=rate_limits.count+1 WHERE rate_limits.count<limit_per_minute RETURNING count INTO admitted;
  IF admitted IS NULL THEN RAISE EXCEPTION 'RATE_LIMIT'; END IF;
  p_text:=public.mask_pii(p_text);p_location:=public.mask_pii(p_location);
  INSERT INTO public.incidents(created_by,title,reported_location)
    VALUES(p_owner,left(coalesce(nullif(trim(p_text),''),CASE WHEN p_pending_count>0 THEN 'Media report awaiting upload' ELSE 'Report awaiting assessment' END),120),nullif(trim(p_location),'')) RETURNING id INTO incident;
  INSERT INTO public.original_reports(incident_id,created_by,original_text,reported_location,channel,idempotency_key,language_region,regional_language)
    VALUES(incident,p_owner,trim(p_text),nullif(trim(p_location),''),p_channel,p_key,p_region,p_language) RETURNING * INTO report;
  INSERT INTO public.private_report_sources(report_id,owner_id,text,reported_location,language_region,regional_language,source_class,fingerprint)
    VALUES(report.id,p_owner,exact_text,exact_location,p_region,p_language,source_class,fingerprint);
  INSERT INTO public.processing_jobs(report_id) VALUES(report.id);
  PERFORM public.log_incident_event(incident,'report_received',NULL,jsonb_build_object('report_id',report.id,'channel',p_channel,'pending_attachment_count',p_pending_count));
  RETURN jsonb_build_object('report_id',report.id,'incident_id',incident);
END$$;

-- Preserve raw attachment metadata before the established masked registration.
ALTER FUNCTION public.register_media(uuid,text,text,text,bigint) RENAME TO register_masked_media;
REVOKE ALL ON FUNCTION public.register_masked_media(uuid,text,text,text,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.register_media(p_report_id uuid,p_kind text,p_filename text,p_mime text,p_bytes bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE registration jsonb;
BEGIN
  registration:=public.register_masked_media(p_report_id,p_kind,p_filename,p_mime,p_bytes);
  INSERT INTO public.private_media_sources(media_id,report_id,filename,kind,mime,bytes)
    VALUES((registration->>'id')::uuid,p_report_id,p_filename,p_kind,p_mime,p_bytes);
  RETURN registration;
END$$;
CREATE OR REPLACE FUNCTION public.register_offline_media(p_report_id uuid,p_kind text,p_filename text,p_mime text,p_bytes bigint,p_submission_key uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE asset public.media_assets; source public.private_media_sources; registration jsonb;
BEGIN
  PERFORM 1 FROM public.original_reports WHERE id=p_report_id AND created_by=auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF p_submission_key IS NULL THEN RAISE EXCEPTION 'INVALID_SUBMISSION_KEY'; END IF;
  SELECT * INTO asset FROM public.media_assets WHERE report_id=p_report_id AND submission_key=p_submission_key;
  IF NOT FOUND THEN
    registration:=public.register_media(p_report_id,p_kind,p_filename,p_mime,p_bytes);
    UPDATE public.media_assets SET submission_key=p_submission_key WHERE id=(registration->>'id')::uuid RETURNING * INTO asset;
  ELSE
    SELECT * INTO source FROM public.private_media_sources WHERE media_id=asset.id;
    IF NOT FOUND THEN RAISE EXCEPTION 'SOURCE_REPLAY_UNVERIFIABLE'; END IF;
    IF (source.kind,source.filename,source.mime,source.bytes) IS DISTINCT FROM (p_kind,p_filename,p_mime,p_bytes)
      THEN RAISE EXCEPTION 'SUBMISSION_KEY_CONFLICT'; END IF;
  END IF;
  RETURN jsonb_build_object('id',asset.id,'storage_path',asset.storage_path,'status',asset.status,
    'uploaded',asset.uploaded_at IS NOT NULL,'object_present',EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='incident-media-raw' AND name=asset.storage_path));
END$$;

CREATE FUNCTION public.read_private_report_source(p_report_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE report public.original_reports; source public.private_report_sources; actor_role text; attachments jsonb;
BEGIN
  SELECT role INTO actor_role FROM public.profiles WHERE id=auth.uid();
  SELECT * INTO report FROM public.original_reports WHERE id=p_report_id;
  IF NOT FOUND OR auth.uid() IS NULL OR actor_role IS NULL OR actor_role NOT IN ('citizen','operator','administrator')
    OR (actor_role='citizen' AND report.created_by<>auth.uid()) THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='42501'; END IF;
  PERFORM public.log_incident_event(report.incident_id,'private_source_read',NULL,jsonb_build_object('report_id',report.id));
  SELECT * INTO source FROM public.private_report_sources WHERE report_id=p_report_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('available',false,'reason','Exact source was not retained for this historical report.'); END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',media_id,'filename',filename,'kind',kind,'mime',mime,'bytes',bytes) ORDER BY captured_at,media_id),'[]')
    INTO attachments FROM public.private_media_sources WHERE report_id=p_report_id;
  RETURN jsonb_build_object('available',true,'text',source.text,'reportedLocation',source.reported_location,
    'capturedAt',source.captured_at,'version',source.version,'fingerprint',source.fingerprint,'attachments',attachments);
END$$;
REVOKE ALL ON FUNCTION public.keep_private_source(),public.read_private_report_source(uuid),public.register_media(uuid,text,text,text,bigint)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.read_private_report_source(uuid),public.register_media(uuid,text,text,text,bigint) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
