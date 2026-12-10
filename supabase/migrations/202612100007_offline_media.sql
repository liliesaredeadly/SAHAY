BEGIN;

ALTER TABLE public.media_assets ADD COLUMN submission_key uuid;
CREATE UNIQUE INDEX media_submission_key ON public.media_assets(report_id, submission_key)
  WHERE submission_key IS NOT NULL;

-- The report lock also serializes legacy registrations and the four-attachment limit.
CREATE FUNCTION public.register_offline_media(
  p_report_id uuid, p_kind text, p_filename text, p_mime text, p_bytes bigint, p_submission_key uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_asset public.media_assets;
  v_registration jsonb;
BEGIN
  PERFORM 1 FROM public.original_reports WHERE id=p_report_id AND created_by=auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF p_submission_key IS NULL THEN RAISE EXCEPTION 'INVALID_SUBMISSION_KEY'; END IF;
  SELECT * INTO v_asset FROM public.media_assets WHERE report_id=p_report_id AND submission_key=p_submission_key;
  IF NOT FOUND THEN
    v_registration := public.register_media(p_report_id,p_kind,p_filename,p_mime,p_bytes);
    UPDATE public.media_assets SET submission_key=p_submission_key WHERE id=(v_registration->>'id')::uuid RETURNING * INTO v_asset;
  ELSIF (v_asset.kind,v_asset.filename,v_asset.mime,v_asset.bytes)
    IS DISTINCT FROM (p_kind,trim(public.mask_pii(p_filename)),p_mime,p_bytes) THEN
    RAISE EXCEPTION 'SUBMISSION_KEY_CONFLICT';
  END IF;
  RETURN jsonb_build_object('id',v_asset.id,'storage_path',v_asset.storage_path,'status',v_asset.status,
    'uploaded',v_asset.uploaded_at IS NOT NULL,
    'object_present',EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='incident-media-raw' AND name=v_asset.storage_path));
END $$;
REVOKE ALL ON FUNCTION public.register_offline_media(uuid,text,text,text,bigint,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.register_offline_media(uuid,text,text,text,bigint,uuid) TO authenticated;

COMMIT;
