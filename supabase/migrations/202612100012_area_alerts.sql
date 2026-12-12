BEGIN;

CREATE TABLE public.weather_areas (
  owner_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  state text NOT NULL CHECK (length(state) BETWEEN 2 AND 80),
  district text NOT NULL CHECK (length(district) BETWEEN 1 AND 80),
  language text NOT NULL CHECK (language ~ '^[a-z]{2,3}(-[A-Za-z]{2,8})?$'),
  latitude numeric(5,2) CHECK (latitude BETWEEN -90 AND 90),
  longitude numeric(5,2) CHECK (longitude BETWEEN -180 AND 180),
  sms_phone text CHECK (sms_phone ~ '^\+[1-9][0-9]{7,14}$'),
  version uuid NOT NULL DEFAULT gen_random_uuid(),
  CHECK ((latitude IS NULL) = (longitude IS NULL))
);
ALTER TABLE public.weather_areas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.weather_areas FROM PUBLIC,anon,authenticated;
GRANT SELECT(owner_id,state,district,language,latitude,longitude,version) ON public.weather_areas TO authenticated;
CREATE POLICY own_weather_area ON public.weather_areas FOR SELECT TO authenticated USING (owner_id=auth.uid());

CREATE TABLE public.weather_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES public.weather_areas(owner_id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE CHECK(length(endpoint)<=2048),
  keys jsonb NOT NULL
);
CREATE INDEX weather_devices_owner ON public.weather_devices(owner_id);
ALTER TABLE public.weather_devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.weather_devices FROM PUBLIC,anon,authenticated;

CREATE TABLE public.weather_notice_state (
  owner_id uuid NOT NULL REFERENCES public.weather_areas(owner_id) ON DELETE CASCADE,
  channel_key text NOT NULL, event_key text NOT NULL,
  last_hash text, last_issued timestamptz, aliases text[] NOT NULL DEFAULT '{}', claim uuid, lease_until timestamptz,
  touched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(owner_id,channel_key,event_key)
);
ALTER TABLE public.weather_notice_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.weather_notice_state FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.weather_areas TO service_role;
GRANT SELECT,DELETE ON public.weather_devices TO service_role;
GRANT DELETE ON public.weather_notice_state TO service_role;
GRANT SELECT(touched_at) ON public.weather_notice_state TO service_role;

CREATE FUNCTION public.save_weather_area(p_state text,p_district text,p_language text,p_latitude numeric,p_longitude numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  INSERT INTO public.weather_areas(owner_id,state,district,language,latitude,longitude)
    VALUES(auth.uid(),trim(p_state),trim(p_district),p_language,p_latitude,p_longitude)
    ON CONFLICT(owner_id) DO UPDATE SET state=excluded.state,district=excluded.district,
      language=excluded.language,latitude=excluded.latitude,longitude=excluded.longitude,version=gen_random_uuid();
END$$;
CREATE FUNCTION public.forget_weather_area() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  DELETE FROM public.weather_areas WHERE owner_id=auth.uid();
$$;
CREATE FUNCTION public.weather_channel_status(p_endpoint text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('sms',EXISTS(SELECT 1 FROM public.weather_areas WHERE owner_id=auth.uid() AND sms_phone IS NOT NULL),
    'push',EXISTS(SELECT 1 FROM public.weather_devices WHERE owner_id=auth.uid() AND endpoint=p_endpoint));
$$;
CREATE FUNCTION public.set_weather_sms(p_enabled boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE phone_number text;
BEGIN
  IF p_enabled THEN
    SELECT '+'||ltrim(to_jsonb(u)->>'phone','+') INTO phone_number FROM auth.users u WHERE u.id=auth.uid()
      AND to_jsonb(u)->>'phone_confirmed_at' IS NOT NULL;
    IF phone_number IS NULL OR phone_number !~ '^\+[1-9][0-9]{7,14}$' THEN RAISE EXCEPTION 'VERIFY_PHONE_FIRST'; END IF;
  END IF;
  UPDATE public.weather_areas SET sms_phone=phone_number,version=gen_random_uuid() WHERE owner_id=auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'SAVE_AREA_FIRST'; END IF;
END$$;
CREATE FUNCTION public.set_weather_device(p_endpoint text,p_keys jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF p_keys IS NULL THEN
    DELETE FROM public.weather_devices WHERE owner_id=auth.uid() AND endpoint=p_endpoint;
    RETURN;
  END IF;
  PERFORM 1 FROM public.weather_areas WHERE owner_id=auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SAVE_AREA_FIRST'; END IF;
  IF length(p_endpoint)>2048 OR p_endpoint !~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[A-Za-z0-9-]+\.notify\.windows\.com|web\.push\.apple\.com)/[^[:space:]]+$'
     OR coalesce(p_keys->>'auth','') !~ '^[a-zA-Z0-9_-]{22}$' OR coalesce(p_keys->>'p256dh','') !~ '^[a-zA-Z0-9_-]{87}$'
  THEN RAISE EXCEPTION 'INVALID_DEVICE'; END IF;
  IF (SELECT count(*) FROM public.weather_devices WHERE owner_id=auth.uid() AND endpoint<>p_endpoint)>=5 THEN RAISE EXCEPTION 'DEVICE_LIMIT'; END IF;
  INSERT INTO public.weather_devices(owner_id,endpoint,keys) VALUES(auth.uid(),p_endpoint,jsonb_build_object('auth',p_keys->>'auth','p256dh',p_keys->>'p256dh'))
  ON CONFLICT(endpoint) DO UPDATE SET keys=excluded.keys WHERE weather_devices.owner_id=auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'DEVICE_IN_USE'; END IF;
END$$;

-- Recheck area and opt-in before claiming. An explicit cancellation only goes to recipients
-- who received the corresponding warning. Concurrent workers share a bounded delivery lease.
CREATE FUNCTION public.claim_weather_notice(p_owner uuid,p_version uuid,p_channel text,p_event text,p_hash text,p_issued timestamptz,p_cancel boolean,p_refs text[],p_notice text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE token uuid:=gen_random_uuid(); root_key text;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.weather_areas a WHERE a.owner_id=p_owner AND a.version=p_version AND
    (EXISTS(SELECT 1 FROM public.weather_devices d WHERE d.owner_id=a.owner_id AND d.id::text=p_channel)
     OR (p_channel='sms' AND a.sms_phone IS NOT NULL AND EXISTS(SELECT 1 FROM auth.users u WHERE u.id=a.owner_id
         AND to_jsonb(u)->>'phone_confirmed_at' IS NOT NULL AND a.sms_phone='+'||ltrim(to_jsonb(u)->>'phone','+')))))
  THEN RETURN NULL; END IF;
  SELECT event_key INTO root_key FROM public.weather_notice_state WHERE owner_id=p_owner AND channel_key=p_channel AND
    (event_key=p_event OR aliases && p_refs) ORDER BY (event_key=p_event) DESC,touched_at DESC LIMIT 1;
  root_key:=coalesce(root_key,p_event);
  IF p_cancel AND NOT EXISTS(SELECT 1 FROM public.weather_notice_state WHERE owner_id=p_owner AND channel_key=p_channel AND event_key=root_key AND last_hash IS NOT NULL)
  THEN RETURN NULL; END IF;
  -- A reissuance with identical guidance can still be referenced by a later cancellation.
  UPDATE public.weather_notice_state SET aliases=array_append(aliases,p_notice),last_issued=p_issued,touched_at=now()
    WHERE owner_id=p_owner AND channel_key=p_channel AND event_key=root_key AND last_hash=p_hash
      AND (claim IS NULL OR lease_until<now()) AND last_issued<=p_issued AND NOT (p_notice=ANY(aliases));
  IF FOUND THEN RETURN NULL; END IF;
  INSERT INTO public.weather_notice_state AS s(owner_id,channel_key,event_key,aliases,claim,lease_until)
  VALUES(p_owner,p_channel,root_key,ARRAY[p_notice,p_event],token,now()+interval '2 minutes')
  ON CONFLICT(owner_id,channel_key,event_key) DO UPDATE SET claim=token, lease_until=now()+interval '2 minutes', touched_at=now(),
    aliases=ARRAY(SELECT DISTINCT x FROM unnest(s.aliases || excluded.aliases) x)
    WHERE (s.claim IS NULL OR s.lease_until<now()) AND s.last_hash IS DISTINCT FROM p_hash AND (s.last_issued IS NULL OR s.last_issued<=p_issued);
  IF FOUND THEN RETURN token; END IF;
  RETURN NULL;
END$$;
CREATE FUNCTION public.finish_weather_notice(p_claim uuid,p_hash text,p_issued timestamptz,p_sent boolean)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  UPDATE public.weather_notice_state SET last_hash=CASE WHEN p_sent THEN p_hash ELSE last_hash END,
    last_issued=CASE WHEN p_sent THEN p_issued ELSE last_issued END, claim=NULL,lease_until=NULL,touched_at=now() WHERE claim=p_claim;
$$;
CREATE UNIQUE INDEX weather_active_claim ON public.weather_notice_state(claim) WHERE claim IS NOT NULL;

CREATE FUNCTION public.weather_recipient_page(p_after uuid,p_limit integer)
RETURNS TABLE(owner_id uuid,version uuid,state text,district text,language text,sms_phone text,devices jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT a.owner_id,a.version,a.state,a.district,a.language,a.sms_phone,
    coalesce((SELECT jsonb_agg(jsonb_build_object('id',d.id,'endpoint',d.endpoint,'keys',d.keys)) FROM public.weather_devices d WHERE d.owner_id=a.owner_id),'[]')
  FROM public.weather_areas a WHERE (p_after IS NULL OR a.owner_id>p_after)
    AND (a.sms_phone IS NOT NULL OR EXISTS(SELECT 1 FROM public.weather_devices d WHERE d.owner_id=a.owner_id))
  ORDER BY a.owner_id LIMIT least(100,greatest(1,p_limit));
$$;
REVOKE ALL ON FUNCTION public.save_weather_area(text,text,text,numeric,numeric),public.forget_weather_area(),
 public.weather_channel_status(text),public.set_weather_sms(boolean),public.set_weather_device(text,jsonb),
 public.weather_recipient_page(uuid,integer),public.claim_weather_notice(uuid,uuid,text,text,text,timestamptz,boolean,text[],text),public.finish_weather_notice(uuid,text,timestamptz,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.save_weather_area(text,text,text,numeric,numeric),public.forget_weather_area(),
 public.weather_channel_status(text),public.set_weather_sms(boolean),public.set_weather_device(text,jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.weather_recipient_page(uuid,integer),public.claim_weather_notice(uuid,uuid,text,text,text,timestamptz,boolean,text[],text),public.finish_weather_notice(uuid,text,timestamptz,boolean) TO service_role;
COMMIT;
