BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';

-- Application ceilings leave room for processed copies. Project administrators can
-- deliberately lower/raise them after reviewing the hosting allocation.
CREATE TABLE public.media_storage_limits (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  account_bytes bigint NOT NULL DEFAULT 104857600 CHECK(account_bytes>0),
  global_bytes bigint NOT NULL DEFAULT 268435456 CHECK(global_bytes>0)
);
INSERT INTO public.media_storage_limits(singleton) VALUES(true);
CREATE TABLE public.media_storage_reservations (
  media_id uuid PRIMARY KEY REFERENCES public.media_assets(id) ON DELETE CASCADE,
  report_id uuid NOT NULL REFERENCES public.original_reports(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES public.profiles(id),
  raw_bytes bigint NOT NULL CHECK(raw_bytes>0),
  cleanup_requested_at timestamptz,
  object_observed boolean NOT NULL DEFAULT false,
  cleanup_claim uuid,
  cleanup_lease_until timestamptz,
  cleared_at timestamptz
);
CREATE INDEX media_storage_charged_owner ON public.media_storage_reservations(owner_id) WHERE cleared_at IS NULL;
CREATE INDEX media_storage_charged_report ON public.media_storage_reservations(report_id) WHERE cleared_at IS NULL;
CREATE INDEX media_storage_cleanup ON public.media_storage_reservations(cleanup_requested_at) WHERE cleared_at IS NULL AND cleanup_requested_at IS NOT NULL;
ALTER TABLE public.media_storage_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_storage_reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.media_storage_limits,public.media_storage_reservations FROM PUBLIC,anon,authenticated,service_role;

-- Existing evidence is never removed to satisfy a new ceiling. Count its known
-- raw size conservatively and stop new admissions if the allocation is full.
INSERT INTO public.media_storage_reservations(media_id,report_id,owner_id,raw_bytes,cleanup_requested_at,object_observed)
SELECT m.id,m.report_id,m.created_by,greatest(m.bytes,CASE WHEN o.metadata->>'size' ~ '^[0-9]{1,10}$' THEN (o.metadata->>'size')::bigint ELSE 0 END),
  CASE WHEN m.status='rejected' AND m.error='Upload cancelled' THEN now() END,o.name IS NOT NULL
FROM public.media_assets m LEFT JOIN storage.objects o ON o.bucket_id='incident-media-raw' AND o.name=m.storage_path;

CREATE FUNCTION public.reserve_media_storage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE limits public.media_storage_limits; owner_used bigint; total_used bigint; admission_limit integer; admitted integer;
BEGIN
  SELECT * INTO STRICT limits FROM public.media_storage_limits WHERE singleton FOR UPDATE;
  IF (SELECT count(*) FROM public.media_storage_reservations WHERE report_id=NEW.report_id AND cleared_at IS NULL)>=4
    THEN RAISE EXCEPTION 'MEDIA_LIMIT'; END IF;
  SELECT coalesce(sum(raw_bytes) FILTER(WHERE owner_id=NEW.created_by),0),coalesce(sum(raw_bytes),0)
    INTO owner_used,total_used FROM public.media_storage_reservations WHERE cleared_at IS NULL;
  IF owner_used+NEW.bytes>limits.account_bytes OR total_used+NEW.bytes>limits.global_bytes
    THEN RAISE EXCEPTION 'MEDIA_STORAGE_LIMIT' USING ERRCODE='P0001'; END IF;
  SELECT CASE WHEN role IN ('operator','administrator') THEN 1000 ELSE 20 END INTO admission_limit
    FROM public.profiles WHERE id=NEW.created_by;
  INSERT INTO public.rate_limits(user_id,window_start,count) VALUES(NEW.created_by,date_trunc('minute',now()),1)
    ON CONFLICT(user_id,window_start) DO UPDATE SET count=rate_limits.count+1 WHERE rate_limits.count<admission_limit RETURNING count INTO admitted;
  IF admitted IS NULL THEN RAISE EXCEPTION 'RATE_LIMIT'; END IF;
  RETURN NEW;
END$$;
CREATE FUNCTION public.record_media_storage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  INSERT INTO public.media_storage_reservations(media_id,report_id,owner_id,raw_bytes)
    VALUES(NEW.id,NEW.report_id,NEW.created_by,NEW.bytes);
  RETURN NEW;
END$$;
CREATE TRIGGER reserve_media_storage BEFORE INSERT ON public.media_assets FOR EACH ROW EXECUTE FUNCTION public.reserve_media_storage();
CREATE TRIGGER record_media_storage AFTER INSERT ON public.media_assets FOR EACH ROW EXECUTE FUNCTION public.record_media_storage();

CREATE FUNCTION public.queue_cancelled_media_cleanup() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  UPDATE public.media_storage_reservations SET cleanup_requested_at=coalesce(cleanup_requested_at,clock_timestamp())
    ,object_observed=object_observed OR EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='incident-media-raw' AND name=NEW.storage_path)
    WHERE media_id=NEW.id AND cleared_at IS NULL;
  RETURN NEW;
END$$;
CREATE TRIGGER queue_cancelled_media_cleanup AFTER UPDATE OF status,error ON public.media_assets
  FOR EACH ROW WHEN(NEW.status='rejected' AND NEW.error='Upload cancelled') EXECUTE FUNCTION public.queue_cancelled_media_cleanup();

-- Serialize the final metadata INSERT authorization against cancellation. Once
-- cancellation wins the lock, delayed direct/TUS finalization cannot add an object.
CREATE OR REPLACE FUNCTION public.media_object_allowed(p_bucket text,p_name text,p_write boolean DEFAULT false,p_delete boolean DEFAULT false)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE m public.media_assets;
BEGIN
  IF p_write THEN
    IF p_bucket<>'incident-media-raw' THEN RETURN false; END IF;
    SELECT * INTO m FROM public.media_assets WHERE storage_path=p_name AND status='pending'
      AND (created_by=auth.uid() OR public.is_operator()) FOR UPDATE;
    RETURN FOUND AND p_bucket='incident-media-raw' AND m.status='pending'
      AND (m.created_by=auth.uid() OR public.is_operator());
  END IF;
  SELECT * INTO m FROM public.media_assets WHERE
    (p_bucket='incident-media-raw' AND storage_path=p_name) OR (p_bucket='incident-media-processed' AND processed_path=p_name);
  IF NOT FOUND THEN RETURN false; END IF;
  IF p_delete THEN RETURN p_bucket='incident-media-raw' AND m.status='rejected' AND (m.created_by=auth.uid() OR public.is_operator()); END IF;
  RETURN public.can_read_report(m.report_id);
END$$;

-- Storage's system metadata records the received bytes. A caller cannot reserve
-- one byte and consume the bucket's 25 MiB object allowance before finalization.
CREATE FUNCTION public.media_upload_metadata_allowed(p_name text,p_metadata jsonb) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT EXISTS(SELECT 1 FROM public.media_assets m JOIN public.media_storage_reservations r ON r.media_id=m.id
    WHERE m.storage_path=p_name AND m.status='pending' AND r.cleared_at IS NULL
      AND (m.created_by=auth.uid() OR public.is_operator())
      -- TUS authorizes with contentLength before upload, then Storage performs a
      -- final caller-policy check with the actual backend size before commit.
      AND CASE WHEN coalesce(p_metadata->>'size',p_metadata->>'contentLength') ~ '^[0-9]{1,10}$'
        THEN coalesce(p_metadata->>'size',p_metadata->>'contentLength')::bigint=r.raw_bytes ELSE false END
      AND p_metadata->>'mimetype'=m.mime)
$$;
REVOKE ALL ON FUNCTION public.media_upload_metadata_allowed(text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.media_upload_metadata_allowed(text,jsonb) TO authenticated;
ALTER POLICY sahay_raw_media_upload ON storage.objects
  WITH CHECK(public.media_object_allowed(bucket_id,name,true) AND public.media_upload_metadata_allowed(name,metadata));

CREATE FUNCTION public.claim_cancelled_media_cleanup(p_limit integer DEFAULT 10) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE item record; token uuid; results jsonb:='[]'; locked_asset public.media_assets; reservation public.media_storage_reservations;
BEGIN
  PERFORM public.assert_service();
  FOR item IN SELECT r.media_id,m.storage_path FROM public.media_storage_reservations r JOIN public.media_assets m ON m.id=r.media_id
    WHERE r.cleared_at IS NULL AND r.cleanup_requested_at IS NOT NULL
      AND (r.cleanup_lease_until IS NULL OR r.cleanup_lease_until<clock_timestamp())
      AND m.status='rejected' AND m.error='Upload cancelled'
    ORDER BY r.cleanup_requested_at,r.media_id LIMIT least(20,greatest(1,coalesce(p_limit,10))) LOOP
    SELECT * INTO locked_asset FROM public.media_assets WHERE id=item.media_id FOR UPDATE SKIP LOCKED;
    IF NOT FOUND THEN CONTINUE; END IF;
    SELECT * INTO reservation FROM public.media_storage_reservations WHERE media_id=item.media_id
      AND cleared_at IS NULL AND (cleanup_lease_until IS NULL OR cleanup_lease_until<clock_timestamp()) FOR UPDATE SKIP LOCKED;
    IF NOT FOUND OR locked_asset.status<>'rejected' OR locked_asset.error IS DISTINCT FROM 'Upload cancelled' THEN CONTINUE; END IF;
    token:=gen_random_uuid();
    UPDATE public.media_storage_reservations SET cleanup_claim=token,cleanup_lease_until=clock_timestamp()+interval '2 minutes',
      object_observed=object_observed OR EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='incident-media-raw' AND name=item.storage_path) WHERE media_id=item.media_id;
    results:=results||jsonb_build_array(jsonb_build_object('mediaId',item.media_id,'path',item.storage_path,'claim',token));
  END LOOP;
  RETURN results;
END$$;
CREATE FUNCTION public.finish_cancelled_media_cleanup(p_media_id uuid,p_claim uuid,p_deleted boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE item public.media_storage_reservations; asset public.media_assets;
BEGIN
  PERFORM public.assert_service();
  PERFORM 1 FROM public.media_storage_limits WHERE singleton FOR UPDATE;
  SELECT * INTO asset FROM public.media_assets WHERE id=p_media_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT * INTO item FROM public.media_storage_reservations WHERE media_id=p_media_id FOR UPDATE;
  IF NOT FOUND OR p_claim IS NULL OR item.cleanup_claim IS NULL OR item.cleanup_lease_until IS NULL
    OR item.cleanup_claim IS DISTINCT FROM p_claim OR item.cleanup_lease_until<=clock_timestamp() OR item.cleared_at IS NOT NULL THEN RETURN false; END IF;
  IF asset.status<>'rejected' OR asset.error IS DISTINCT FROM 'Upload cancelled' THEN RETURN false; END IF;
  -- A success deleting an absent key does not prove a preflighted TUS upload's
  -- uncommitted bytes were deleted. Retain that ambiguous reservation for review.
  -- Remembering a previously observed object also makes a lost delete ACK safe:
  -- the next idempotent API delete plus metadata absence can finish the same job.
  IF p_deleted IS TRUE AND item.object_observed AND NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='incident-media-raw' AND name=asset.storage_path) THEN
    UPDATE public.media_storage_reservations SET cleared_at=clock_timestamp(),cleanup_claim=NULL,cleanup_lease_until=NULL WHERE media_id=p_media_id;
    RETURN true;
  END IF;
  UPDATE public.media_storage_reservations SET cleanup_claim=NULL,
    cleanup_lease_until=clock_timestamp()+CASE WHEN object_observed THEN interval '1 minute' ELSE interval '10 minutes' END WHERE media_id=p_media_id;
  RETURN false;
END$$;
REVOKE ALL ON FUNCTION public.reserve_media_storage(),public.record_media_storage(),public.queue_cancelled_media_cleanup(),
  public.claim_cancelled_media_cleanup(integer),public.finish_cancelled_media_cleanup(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.claim_cancelled_media_cleanup(integer),public.finish_cancelled_media_cleanup(uuid,uuid,boolean) TO service_role;

CREATE FUNCTION public.media_storage_overview() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE summary jsonb; limits public.media_storage_limits;
BEGIN
  PERFORM public.assert_operator();
  SELECT * INTO STRICT limits FROM public.media_storage_limits WHERE singleton;
  SELECT jsonb_build_object('chargedBytes',coalesce(sum(raw_bytes),0),'chargedObjects',count(*),
    'cleanupPending',count(*) FILTER(WHERE cleanup_requested_at IS NOT NULL AND object_observed),
    'unconfirmedCancelled',count(*) FILTER(WHERE cleanup_requested_at IS NOT NULL AND NOT object_observed),
    'unconfirmedBytes',coalesce(sum(raw_bytes) FILTER(WHERE cleanup_requested_at IS NOT NULL AND NOT object_observed),0),
    'globalLimitBytes',limits.global_bytes,'accountLimitBytes',limits.account_bytes)
    INTO summary FROM public.media_storage_reservations WHERE cleared_at IS NULL;
  RETURN summary;
END$$;
REVOKE ALL ON FUNCTION public.media_storage_overview() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.media_storage_overview() TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
