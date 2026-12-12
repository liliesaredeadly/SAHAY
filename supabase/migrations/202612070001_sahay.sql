-- SAHAY: immutable intake, human decisions and recoverable, fenced background work.
-- Supabase provides auth.users/auth.uid/auth.role and the storage schema.
BEGIN;

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL DEFAULT 'Field viewer',
  role text NOT NULL DEFAULT 'field_viewer' CHECK(role IN ('administrator','operator','field_viewer')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'Report awaiting assessment' CHECK(length(title) BETWEEN 1 AND 200),
  disaster_domain text CHECK(disaster_domain IN ('flood','cyclone','fire','earthquake','landslide','infrastructure','other')),
  severity text CHECK(severity IN ('S0','S1','S2','S3','S4')),
  queue_rank integer NOT NULL DEFAULT 5 CHECK(queue_rank BETWEEN 0 AND 5),
  verification_status text NOT NULL DEFAULT 'needs_verification' CHECK(verification_status IN ('needs_verification','confirmed','rejected')),
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','resolved','rejected')),
  reported_location text,
  location_verified boolean NOT NULL DEFAULT false,
  latitude double precision CHECK(latitude BETWEEN -90 AND 90),
  longitude double precision CHECK(longitude BETWEEN -180 AND 180),
  affected_people integer CHECK(affected_people BETWEEN 0 AND 1000000),
  injuries text,
  confidence double precision CHECK(confidence BETWEEN 0 AND 1),
  explanation text NOT NULL DEFAULT 'Awaiting assessment. Unknown facts remain unknown.',
  flags text[] NOT NULL DEFAULT ARRAY['awaiting_assessment'],
  evidence jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(evidence)='array'),
  duplicate_candidate_ids uuid[] NOT NULL DEFAULT '{}',
  canonical_incident_id uuid REFERENCES public.incidents(id) ON DELETE SET NULL,
  human_edited boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(NOT location_verified OR (latitude IS NOT NULL AND longitude IS NOT NULL AND nullif(trim(reported_location),'') IS NOT NULL)),
  CHECK(canonical_incident_id IS DISTINCT FROM id)
);
CREATE TABLE public.original_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id uuid NOT NULL REFERENCES public.incidents(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  original_text text NOT NULL CHECK(length(original_text)<=12000),
  reported_location text CHECK(length(reported_location)<=300),
  channel text NOT NULL CHECK(channel IN ('web','bulk','simulation')),
  idempotency_key uuid,
  processing_status text NOT NULL DEFAULT 'queued' CHECK(processing_status IN ('queued','processing','ready','failed')),
  language text[] NOT NULL DEFAULT '{}',
  normalized_text text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(created_by,idempotency_key)
);
CREATE TABLE public.media_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id uuid NOT NULL REFERENCES public.original_reports(id) ON DELETE CASCADE,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK(kind IN ('image','video','audio')),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','ready','rejected')),
  filename text NOT NULL CHECK(length(filename) BETWEEN 1 AND 255),
  mime text NOT NULL,
  bytes bigint NOT NULL CHECK(bytes>0 AND bytes<=26214400),
  duration_seconds numeric CHECK(duration_seconds IS NULL OR (duration_seconds>0 AND ((kind='video' AND duration_seconds<=30) OR (kind='audio' AND duration_seconds<=60)))),
  storage_path text NOT NULL UNIQUE,
  processed_path text UNIQUE,
  transcript text,
  error text,
  uploaded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.humanitarian_needs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id uuid NOT NULL REFERENCES public.incidents(id) ON DELETE CASCADE,
  domain text NOT NULL CHECK(domain IN ('food_water','rescue_evacuation','medical','life_safety','shelter','missing_persons','vulnerable_population','utilities','sanitation','other')),
  title text NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
  urgency text CHECK(urgency IN ('U0','U1','U2','U3','U4')),
  confidence double precision CHECK(confidence BETWEEN 0 AND 1),
  explanation text NOT NULL DEFAULT '',
  evidence jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(evidence)='array'),
  status text NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','ACKNOWLEDGED','IN_PROGRESS','RESOLUTION_PENDING','RESOLVED')),
  resolution_notes text,
  human_edited boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(status<>'RESOLVED' OR nullif(trim(resolution_notes),'') IS NOT NULL)
);
CREATE TABLE public.resource_suggestions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id uuid NOT NULL REFERENCES public.incidents(id) ON DELETE CASCADE,
  need_domain text NOT NULL CHECK(need_domain IN ('food_water','rescue_evacuation','medical','life_safety','shelter','missing_persons','vulnerable_population','utilities','sanitation','other')),
  resource text NOT NULL,
  rationale text NOT NULL,
  urgency text CHECK(urgency IN ('U0','U1','U2','U3','U4')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.processing_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id uuid NOT NULL UNIQUE REFERENCES public.original_reports(id) ON DELETE CASCADE,
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('waiting_upload','pending','processing','done','failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
  retry_count integer NOT NULL DEFAULT 0 CHECK(retry_count>=0),
  worker_id text,
  available_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.ai_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id uuid NOT NULL REFERENCES public.original_reports(id) ON DELETE CASCADE,
  incident_id uuid NOT NULL REFERENCES public.incidents(id) ON DELETE CASCADE,
  job_id uuid REFERENCES public.processing_jobs(id) ON DELETE SET NULL,
  attempt integer NOT NULL,
  result jsonb,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.extracted_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id uuid NOT NULL REFERENCES public.incidents(id) ON DELETE CASCADE,
  report_id uuid NOT NULL REFERENCES public.original_reports(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES public.ai_assessments(id) ON DELETE CASCADE,
  field text NOT NULL,
  value jsonb,
  quote text NOT NULL CHECK(length(quote) BETWEEN 1 AND 4000),
  source text NOT NULL CHECK(source IN ('text','transcript','image','video')),
  at_seconds numeric CHECK(at_seconds>=0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.incident_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id uuid REFERENCES public.incidents(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role text NOT NULL,
  action text NOT NULL,
  notes text,
  detail jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.verification_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id uuid NOT NULL REFERENCES public.incidents(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  verification_status text NOT NULL CHECK(verification_status IN ('needs_verification','confirmed','rejected')),
  location_verified boolean NOT NULL DEFAULT false,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.duplicate_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id uuid NOT NULL UNIQUE REFERENCES public.incidents(id) ON DELETE CASCADE,
  canonical_id uuid NOT NULL REFERENCES public.incidents(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes text NOT NULL CHECK(nullif(trim(notes),'') IS NOT NULL),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(incident_id<>canonical_id)
);
CREATE TABLE public.resolution_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id uuid NOT NULL REFERENCES public.incidents(id) ON DELETE CASCADE,
  need_id uuid REFERENCES public.humanitarian_needs(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  action text NOT NULL CHECK(action IN ('need_resolved','incident_resolved','reopened')),
  notes text NOT NULL CHECK(nullif(trim(notes),'') IS NOT NULL),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.rate_limits (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  window_start timestamptz NOT NULL,
  count integer NOT NULL DEFAULT 0,
  PRIMARY KEY(user_id,window_start)
);
CREATE TABLE public.ai_usage (id text PRIMARY KEY,count bigint NOT NULL DEFAULT 0,updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX incidents_queue ON public.incidents(status,severity,created_at,id);
CREATE INDEX incidents_priority_page ON public.incidents(status,severity ASC NULLS LAST,created_at DESC,id DESC);
CREATE INDEX incidents_need_priority_page ON public.incidents(status,queue_rank,created_at DESC,id DESC);
CREATE INDEX reports_incident ON public.original_reports(incident_id,created_at);
CREATE INDEX media_report ON public.media_assets(report_id);
CREATE INDEX needs_incident ON public.humanitarian_needs(incident_id,status);
CREATE INDEX jobs_due ON public.processing_jobs(state,available_at,lease_until);
CREATE INDEX audit_incident ON public.incident_audit_logs(incident_id,created_at);
CREATE INDEX evidence_report ON public.extracted_evidence(report_id,field);

CREATE FUNCTION public.handle_new_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  INSERT INTO public.profiles(id,display_name,role) VALUES(NEW.id,coalesce(nullif(left(NEW.raw_user_meta_data->>'display_name',80),''),'Field viewer'),'field_viewer');
  RETURN NEW;
END$$;
CREATE TRIGGER sahay_profile_after_signup AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
INSERT INTO public.profiles(id,display_name,role) SELECT id,coalesce(nullif(left(raw_user_meta_data->>'display_name',80),''),'Field viewer'),'field_viewer' FROM auth.users ON CONFLICT(id) DO NOTHING;
CREATE FUNCTION public.keep_original_report() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
  IF (NEW.id,NEW.incident_id,NEW.created_by,NEW.original_text,NEW.reported_location,NEW.channel,NEW.idempotency_key,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.incident_id,OLD.created_by,OLD.original_text,OLD.reported_location,OLD.channel,OLD.idempotency_key,OLD.created_at) THEN RAISE EXCEPTION 'IMMUTABLE_SOURCE'; END IF;
  RETURN NEW;
END$$;
CREATE TRIGGER original_source_immutable BEFORE UPDATE ON public.original_reports FOR EACH ROW EXECUTE FUNCTION public.keep_original_report();

CREATE FUNCTION public.calculate_queue_rank(p_incident_id uuid,p_severity text) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT least(coalesce(substring(p_severity FROM 2)::integer,5),coalesce((SELECT min(substring(urgency FROM 2)::integer) FROM public.humanitarian_needs WHERE incident_id=p_incident_id AND status<>'RESOLVED'),5))
$$;
CREATE FUNCTION public.set_incident_queue_rank() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN NEW.queue_rank:=public.calculate_queue_rank(NEW.id,NEW.severity);RETURN NEW;END$$;
CREATE TRIGGER incident_queue_rank BEFORE INSERT OR UPDATE OF severity ON public.incidents FOR EACH ROW EXECUTE FUNCTION public.set_incident_queue_rank();
CREATE FUNCTION public.refresh_need_queue_rank() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    UPDATE public.incidents SET queue_rank=public.calculate_queue_rank(id,severity) WHERE id=OLD.incident_id;
    RETURN OLD;
  END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD.incident_id IS DISTINCT FROM NEW.incident_id THEN UPDATE public.incidents SET queue_rank=public.calculate_queue_rank(id,severity) WHERE id=OLD.incident_id;END IF;
  END IF;
  UPDATE public.incidents SET queue_rank=public.calculate_queue_rank(id,severity) WHERE id=NEW.incident_id;
  RETURN NEW;
END$$;
CREATE TRIGGER need_queue_rank AFTER INSERT OR UPDATE OR DELETE ON public.humanitarian_needs FOR EACH ROW EXECUTE FUNCTION public.refresh_need_queue_rank();
CREATE FUNCTION public.sync_linked_incident_status() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NEW.canonical_incident_id IS NULL AND (NEW.status,NEW.verification_status) IS DISTINCT FROM (OLD.status,OLD.verification_status) THEN
    UPDATE public.incidents SET status=NEW.status,verification_status=NEW.verification_status,version=version+1,updated_at=now()
      WHERE canonical_incident_id=NEW.id AND (status,verification_status) IS DISTINCT FROM (NEW.status,NEW.verification_status);
  END IF;
  RETURN NEW;
END$$;
CREATE TRIGGER linked_incident_status AFTER UPDATE OF status,verification_status ON public.incidents FOR EACH ROW EXECUTE FUNCTION public.sync_linked_incident_status();

-- Bounded pattern masking is repeated at the RPC boundary, where browser callers
-- cannot bypass it. Small counts and structured numeric facts are left intact.
CREATE FUNCTION public.mask_pii(p_text text) RETURNS text LANGUAGE plpgsql IMMUTABLE STRICT SET search_path=public,pg_temp AS $$
DECLARE v_text text:=p_text;
BEGIN
  IF v_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN v_text;END IF;
  v_text:=regexp_replace(v_text,$re$\m[[:alnum:]._+%-]+@[[:alnum:].-]+\.[[:alpha:]]{2,}\M$re$,'[EMAIL]','gi');
  v_text:=regexp_replace(v_text,$re$(?<![0-9०-९০-৯])[0-9०-९০-৯]{4}[ -]?[0-9०-९০-৯]{4}[ -]?[0-9०-९০-৯]{4}(?![0-9०-९০-৯])$re$,'[ID]','g');
  v_text:=regexp_replace(v_text,$re$\m[A-Z]{5}[0-9०-९০-৯]{4}[A-Z]\M$re$,'[ID]','gi');
  v_text:=regexp_replace(v_text,$re$((?:\m(?:passport|voter[[:space:]]*id|national[[:space:]]*id|identifier|id[[:space:]]*number|aadhaar|aadhar)\M|आधार|पहचान|পাসপোর্ট|পরিচয়)[[:space:]]*[:#-]?[[:space:]]*)[A-Z0-9०-९০-৯-]{6,20}$re$,'\1[ID]','gi');
  v_text:=regexp_replace(v_text,$re$(?<![0-9०-९০-৯])(?:\+?[9९৯][1१১][ -]?)?[6-9६-९৬-৯][0-9०-९০-৯]{4}[ -]?[0-9०-९০-৯]{5}(?![0-9०-९০-৯])$re$,'[PHONE]','g');
  v_text:=regexp_replace(v_text,$re$(?<![0-9०-९০-৯])(?:\+?[0-9०-९০-৯]{1,3}[ -]?)?\(?[0-9०-९০-৯]{3}\)?[ .-][0-9०-९০-৯]{3}[ .-][0-9०-९০-৯]{4}(?![0-9०-९০-৯])$re$,'[PHONE]','g');
  v_text:=regexp_replace(v_text,$re$((?:\m(?:phone|mobile|tel|contact|call)\M|फोन|मोबाइल|ফোন)[[:space:]]*[:#-]?[[:space:]]*)\+?[0-9०-९০-৯](?:[[:space:]().-]*[0-9०-९০-৯]){6,14}(?![0-9०-९০-৯])$re$,'\1[PHONE]','gi');
  v_text:=regexp_replace(v_text,$re$(?<![0-9०-९০-৯])\+[0-9०-९০-৯](?:[[:space:]().-]*[0-9०-९০-৯]){6,14}(?![0-9०-९০-৯])$re$,'[PHONE]','g');
  v_text:=regexp_replace(v_text,$re$(?<![0-9०-९০-৯])[0-9०-९০-৯]{10,11}(?![0-9०-९০-৯])$re$,'[PHONE]','g');
  v_text:=regexp_replace(v_text,$re$((?:\mname\M|नाम|নাম)[[:space:]]*:[[:space:]]*)[^;\n\r,.]+$re$,'\1[NAME]','gi');
  RETURN v_text;
END$$;
CREATE FUNCTION public.mask_json(p_value jsonb) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE STRICT SET search_path=public,pg_temp AS $$
DECLARE v_masked jsonb;
BEGIN
  CASE jsonb_typeof(p_value)
    WHEN 'string' THEN RETURN to_jsonb(public.mask_pii(p_value#>>'{}'));
    WHEN 'object' THEN SELECT coalesce(jsonb_object_agg(public.mask_pii(key),public.mask_json(value)),'{}') INTO v_masked FROM jsonb_each(p_value);RETURN v_masked;
    WHEN 'array' THEN SELECT coalesce(jsonb_agg(public.mask_json(value) ORDER BY ordinal),'[]') INTO v_masked FROM jsonb_array_elements(p_value) WITH ORDINALITY AS items(value,ordinal);RETURN v_masked;
    ELSE RETURN p_value;
  END CASE;
END$$;

CREATE FUNCTION public.is_operator() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND role IN ('administrator','operator'))
$$;
CREATE FUNCTION public.can_read_report(p_report_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM public.original_reports WHERE id=p_report_id AND (created_by=auth.uid() OR public.is_operator()))
$$;
CREATE FUNCTION public.can_read_incident(p_incident_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM public.incidents WHERE id=p_incident_id AND (created_by=auth.uid() OR verification_status='confirmed' OR public.is_operator()))
$$;
CREATE FUNCTION public.assert_operator() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN IF auth.uid() IS NULL OR NOT public.is_operator() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF; END$$;
CREATE FUNCTION public.assert_service() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN IF coalesce(auth.role(),'')<>'service_role' THEN RAISE EXCEPTION 'FORBIDDEN'; END IF; END$$;
CREATE FUNCTION public.log_incident_event(p_incident_id uuid,p_action text,p_notes text,p_detail jsonb DEFAULT '{}') RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public,pg_temp AS $$
  INSERT INTO public.incident_audit_logs(incident_id,actor_id,actor_role,action,notes,detail) VALUES(p_incident_id,auth.uid(),coalesce((SELECT role FROM public.profiles WHERE id=auth.uid()),'service_role'),p_action,nullif(trim(public.mask_pii(p_notes)),''),public.mask_json(p_detail))
$$;
CREATE FUNCTION public.admin_set_role(p_user_id uuid,p_role text,p_notes text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND role='administrator') OR p_user_id=auth.uid() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF nullif(trim(p_notes),'') IS NULL THEN RAISE EXCEPTION 'NOTES_REQUIRED'; END IF;
  IF p_role NOT IN ('administrator','operator','field_viewer') THEN RAISE EXCEPTION 'INVALID_ROLE'; END IF;
  UPDATE public.profiles SET role=p_role WHERE id=p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  PERFORM public.log_incident_event(NULL,'role_changed',p_notes,jsonb_build_object('user_id',p_user_id,'role',p_role));
  RETURN jsonb_build_object('id',p_user_id,'role',p_role);
END$$;
CREATE FUNCTION public.update_profile(p_display_name text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_profile public.profiles;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF nullif(trim(p_display_name),'') IS NULL OR length(trim(p_display_name))>80 THEN RAISE EXCEPTION 'INVALID_PROFILE'; END IF;
  UPDATE public.profiles SET display_name=trim(p_display_name) WHERE id=auth.uid() RETURNING * INTO v_profile;
  IF NOT FOUND THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  RETURN to_jsonb(v_profile);
END$$;

CREATE FUNCTION public.submit_report(p_text text,p_location text,p_channel text,p_idempotency_key uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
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
  INSERT INTO public.original_reports(incident_id,created_by,original_text,reported_location,channel,idempotency_key) VALUES(v_incident,v_actor,trim(p_text),nullif(trim(p_location),''),p_channel,p_idempotency_key) RETURNING * INTO v_report;
  INSERT INTO public.processing_jobs(report_id) VALUES(v_report.id);
  PERFORM public.log_incident_event(v_incident,'report_received',NULL,jsonb_build_object('report_id',v_report.id));
  RETURN jsonb_build_object('report_id',v_report.id,'incident_id',v_incident);
END$$;

CREATE FUNCTION public.submit_reports(p_reports jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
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
      v_result:=public.submit_report(v_item->>'text',NULL,'bulk',(v_item->>'idempotency_key')::uuid);
      v_accepted:=v_accepted||jsonb_build_array(v_result);
    EXCEPTION WHEN OTHERS THEN
      v_errors:=v_errors||jsonb_build_array(jsonb_build_object('index',v_index,'error','Report could not be accepted. Check the submitted fields and intake limit.'));
    END;
  END LOOP;
  RETURN jsonb_build_object('accepted',v_accepted,'errors',v_errors);
END$$;

CREATE FUNCTION public.register_media(p_report_id uuid,p_kind text,p_filename text,p_mime text,p_bytes bigint) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_report public.original_reports;v_id uuid:=gen_random_uuid();v_path text;
BEGIN
  SELECT * INTO v_report FROM public.original_reports WHERE id=p_report_id FOR UPDATE;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.can_read_report(p_report_id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('image','video','audio') OR nullif(trim(p_filename),'') IS NULL OR length(p_filename)>255 OR p_bytes IS NULL OR p_bytes<=0 OR p_bytes>26214400 THEN RAISE EXCEPTION 'INVALID_MEDIA'; END IF;
  IF (p_kind='image' AND (p_mime NOT IN ('image/jpeg','image/png','image/webp') OR p_bytes>8388608)) OR (p_kind='video' AND p_mime NOT IN ('video/mp4','video/webm','video/ogg')) OR (p_kind='audio' AND p_mime NOT IN ('audio/mpeg','audio/mp4','audio/wav','audio/x-wav','audio/webm','audio/ogg')) OR p_mime IS NULL THEN RAISE EXCEPTION 'INVALID_MEDIA'; END IF;
  IF (SELECT count(*) FROM public.media_assets WHERE report_id=p_report_id AND status<>'rejected')>=4 THEN RAISE EXCEPTION 'MEDIA_LIMIT'; END IF;
  p_filename:=public.mask_pii(p_filename);
  v_path:=auth.uid()::text||'/'||p_report_id::text||'/'||v_id::text||'/source';
  INSERT INTO public.media_assets(id,report_id,created_by,kind,filename,mime,bytes,storage_path) VALUES(v_id,p_report_id,auth.uid(),p_kind,trim(p_filename),p_mime,p_bytes,v_path);
  UPDATE public.processing_jobs SET state='waiting_upload',attempts=attempts+1,lease_until=NULL,worker_id=NULL,updated_at=now() WHERE report_id=p_report_id;
  UPDATE public.original_reports SET processing_status='queued',error=NULL WHERE id=p_report_id;
  PERFORM public.log_incident_event(v_report.incident_id,'media_registered',NULL,jsonb_build_object('media_id',v_id));
  RETURN jsonb_build_object('id',v_id,'storage_path',v_path);
END$$;
CREATE FUNCTION public.finalize_media(p_media_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_media public.media_assets;v_report public.original_reports;v_meta jsonb;
BEGIN
  SELECT r.* INTO v_report FROM public.original_reports r JOIN public.media_assets m ON m.report_id=r.id WHERE m.id=p_media_id FOR UPDATE OF r;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.can_read_report(v_report.id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  SELECT * INTO v_media FROM public.media_assets WHERE id=p_media_id FOR UPDATE;
  IF v_media.uploaded_at IS NOT NULL AND v_media.status<>'rejected' THEN RETURN to_jsonb(v_media); END IF;
  IF v_media.status<>'pending' THEN RAISE EXCEPTION 'INVALID_MEDIA_STATE'; END IF;
  SELECT metadata INTO v_meta FROM storage.objects WHERE bucket_id='incident-media-raw' AND name=v_media.storage_path;
  IF NOT FOUND THEN RAISE EXCEPTION 'MEDIA_NOT_UPLOADED'; END IF;
  IF coalesce(v_meta->>'size','')!~'^[0-9]+$' OR (v_meta->>'size')::bigint<>v_media.bytes OR coalesce(v_meta->>'mimetype','')<>v_media.mime THEN RAISE EXCEPTION 'MEDIA_METADATA_MISMATCH'; END IF;
  UPDATE public.media_assets SET status='processing',uploaded_at=now(),updated_at=now() WHERE id=p_media_id RETURNING * INTO v_media;
  IF NOT EXISTS(SELECT 1 FROM public.media_assets WHERE report_id=v_report.id AND status='pending' AND uploaded_at IS NULL) THEN
    UPDATE public.processing_jobs SET state='pending',attempts=attempts+1,retry_count=0,available_at=now(),lease_until=NULL,worker_id=NULL,updated_at=now() WHERE report_id=v_report.id;
  END IF;
  PERFORM public.log_incident_event(v_report.incident_id,'media_uploaded',NULL,jsonb_build_object('media_id',p_media_id));
  RETURN to_jsonb(v_media);
END$$;
CREATE FUNCTION public.cancel_media(p_media_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_media public.media_assets;v_report public.original_reports;
BEGIN
  SELECT r.* INTO v_report FROM public.original_reports r JOIN public.media_assets m ON m.report_id=r.id WHERE m.id=p_media_id FOR UPDATE OF r;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.can_read_report(v_report.id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  SELECT * INTO v_media FROM public.media_assets WHERE id=p_media_id FOR UPDATE;
  IF v_media.status='ready' THEN RAISE EXCEPTION 'MEDIA_ALREADY_PROCESSED'; END IF;
  UPDATE public.media_assets SET status='rejected',error='Upload cancelled',updated_at=now() WHERE id=p_media_id RETURNING * INTO v_media;
  UPDATE public.processing_jobs SET state=CASE WHEN EXISTS(SELECT 1 FROM public.media_assets WHERE report_id=v_report.id AND status='pending' AND uploaded_at IS NULL) THEN 'waiting_upload' ELSE 'pending' END,attempts=attempts+1,retry_count=0,available_at=now(),lease_until=NULL,worker_id=NULL,updated_at=now() WHERE report_id=v_report.id;
  UPDATE public.original_reports SET processing_status='queued',error=NULL WHERE id=v_report.id;
  PERFORM public.log_incident_event(v_report.incident_id,'media_cancelled','Upload cancelled',jsonb_build_object('media_id',p_media_id));
  RETURN to_jsonb(v_media);
END$$;
CREATE FUNCTION public.retry_report(p_report_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_report public.original_reports;
BEGIN
  SELECT * INTO v_report FROM public.original_reports WHERE id=p_report_id FOR UPDATE;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.can_read_report(p_report_id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF v_report.processing_status IN ('queued','processing') THEN RETURN to_jsonb(v_report); END IF;
  UPDATE public.processing_jobs SET state=CASE WHEN EXISTS(SELECT 1 FROM public.media_assets WHERE report_id=p_report_id AND status='pending' AND uploaded_at IS NULL) THEN 'waiting_upload' ELSE 'pending' END,attempts=attempts+1,retry_count=0,available_at=now(),lease_until=NULL,worker_id=NULL,last_error=NULL,updated_at=now() WHERE report_id=p_report_id;
  UPDATE public.original_reports SET processing_status='queued',error=NULL WHERE id=p_report_id RETURNING * INTO v_report;
  RETURN to_jsonb(v_report);
END$$;

CREATE FUNCTION public.review_incident(p_incident_id uuid,p_version integer,p_action text,p_changes jsonb,p_notes text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_incident public.incidents;v_need jsonb;v_need_id uuid;v_verification text;
BEGIN
  PERFORM public.assert_operator();
  SELECT * INTO v_incident FROM public.incidents WHERE id=p_incident_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_incident.canonical_incident_id IS NOT NULL THEN RAISE EXCEPTION 'CANONICAL_LINK_CONFLICT'; END IF;
  IF v_incident.version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
  p_changes:=public.mask_json(p_changes);p_notes:=public.mask_pii(p_notes);
  IF p_action IN ('edit','reject','reopen','verify_location','resolve') AND nullif(trim(p_notes),'') IS NULL THEN RAISE EXCEPTION 'NOTES_REQUIRED'; END IF;
  IF jsonb_typeof(coalesce(p_changes,'{}'))<>'object' THEN RAISE EXCEPTION 'INVALID_INPUT'; END IF;
  IF p_action='edit' THEN
    IF p_changes ? 'status' OR p_changes ? 'verification_status' OR p_changes ? 'location_verified' THEN RAISE EXCEPTION 'USE_REVIEW_ACTION'; END IF;
    UPDATE public.incidents SET title=CASE WHEN p_changes ? 'title' THEN p_changes->>'title' ELSE title END,disaster_domain=CASE WHEN p_changes ? 'disaster_domain' THEN p_changes->>'disaster_domain' ELSE disaster_domain END,severity=CASE WHEN p_changes ? 'severity' THEN p_changes->>'severity' ELSE severity END,reported_location=CASE WHEN p_changes ? 'reported_location' THEN nullif(trim(p_changes->>'reported_location'),'') ELSE reported_location END,affected_people=CASE WHEN p_changes ? 'affected_people' THEN (p_changes->>'affected_people')::integer ELSE affected_people END,injuries=CASE WHEN p_changes ? 'injuries' THEN p_changes->>'injuries' ELSE injuries END,explanation=CASE WHEN p_changes ? 'explanation' THEN coalesce(p_changes->>'explanation','') ELSE explanation END,location_verified=CASE WHEN p_changes ? 'reported_location' AND (p_changes->>'reported_location') IS DISTINCT FROM reported_location THEN false ELSE location_verified END,latitude=CASE WHEN p_changes ? 'reported_location' AND (p_changes->>'reported_location') IS DISTINCT FROM reported_location THEN NULL ELSE latitude END,longitude=CASE WHEN p_changes ? 'reported_location' AND (p_changes->>'reported_location') IS DISTINCT FROM reported_location THEN NULL ELSE longitude END WHERE id=p_incident_id;
    IF p_changes ? 'needs' THEN
      IF jsonb_typeof(p_changes->'needs')<>'array' OR jsonb_array_length(p_changes->'needs')>20 THEN RAISE EXCEPTION 'INVALID_NEEDS'; END IF;
      FOR v_need IN SELECT value FROM jsonb_array_elements(p_changes->'needs') LOOP
        IF v_need ? 'status' THEN RAISE EXCEPTION 'USE_NEED_TRANSITION'; END IF;
        v_need_id:=nullif(v_need->>'id','')::uuid;
        IF v_need_id IS NULL THEN
          INSERT INTO public.humanitarian_needs(incident_id,domain,title,urgency,explanation,human_edited) VALUES(p_incident_id,v_need->>'domain',v_need->>'title',v_need->>'urgency',coalesce(v_need->>'explanation',''),true);
        ELSE
          UPDATE public.humanitarian_needs SET domain=coalesce(v_need->>'domain',domain),title=coalesce(v_need->>'title',title),urgency=CASE WHEN v_need ? 'urgency' THEN v_need->>'urgency' ELSE urgency END,explanation=coalesce(v_need->>'explanation',explanation),human_edited=true,version=version+1,updated_at=now() WHERE id=v_need_id AND incident_id=p_incident_id;
          IF NOT FOUND THEN RAISE EXCEPTION 'NEED_NOT_FOUND'; END IF;
        END IF;
      END LOOP;
    END IF;
    UPDATE public.incidents SET verification_status='needs_verification',status=CASE WHEN status='resolved' AND EXISTS(SELECT 1 FROM public.humanitarian_needs WHERE incident_id=p_incident_id AND status<>'RESOLVED') THEN 'active' ELSE status END WHERE id=p_incident_id;
  ELSIF p_action IN ('confirm','mark_verification') THEN
    v_verification:=CASE WHEN p_action='confirm' THEN 'confirmed' ELSE 'needs_verification' END;
    IF v_verification NOT IN ('confirmed','needs_verification','rejected') THEN RAISE EXCEPTION 'INVALID_VERIFICATION'; END IF;
    UPDATE public.incidents SET verification_status=v_verification,status=CASE WHEN v_verification='rejected' THEN 'rejected' WHEN status='rejected' THEN 'active' ELSE status END WHERE id=p_incident_id;
  ELSIF p_action='reject' THEN
    UPDATE public.incidents SET status='rejected',verification_status='rejected' WHERE id=p_incident_id;
  ELSIF p_action='verify_location' THEN
    IF nullif(trim(coalesce(p_changes->>'reported_location',v_incident.reported_location)),'') IS NULL OR (p_changes->>'latitude') IS NULL OR (p_changes->>'longitude') IS NULL THEN RAISE EXCEPTION 'LOCATION_REQUIRED'; END IF;
    UPDATE public.incidents SET reported_location=coalesce(nullif(trim(p_changes->>'reported_location'),''),reported_location),latitude=(p_changes->>'latitude')::double precision,longitude=(p_changes->>'longitude')::double precision,location_verified=true WHERE id=p_incident_id;
  ELSIF p_action='reopen' THEN
    UPDATE public.incidents SET status='active',verification_status=CASE WHEN verification_status='rejected' THEN 'needs_verification' ELSE verification_status END WHERE id=p_incident_id;
    UPDATE public.humanitarian_needs SET status='OPEN',resolution_notes=NULL,human_edited=true,version=version+1,updated_at=now() WHERE incident_id=p_incident_id;
    INSERT INTO public.resolution_records(incident_id,actor_id,action,notes) VALUES(p_incident_id,auth.uid(),'reopened',p_notes);
  ELSIF p_action='resolve' THEN
    IF NOT EXISTS(SELECT 1 FROM public.humanitarian_needs WHERE incident_id=p_incident_id) OR EXISTS(SELECT 1 FROM public.humanitarian_needs WHERE incident_id=p_incident_id AND status<>'RESOLVED') THEN RAISE EXCEPTION 'UNRESOLVED_NEEDS'; END IF;
    UPDATE public.incidents SET status='resolved' WHERE id=p_incident_id;
    INSERT INTO public.resolution_records(incident_id,actor_id,action,notes) VALUES(p_incident_id,auth.uid(),'incident_resolved',p_notes);
  ELSE RAISE EXCEPTION 'INVALID_ACTION'; END IF;
  UPDATE public.incidents SET human_edited=true,version=version+1,updated_at=now() WHERE id=p_incident_id RETURNING * INTO v_incident;
  IF p_action IN ('confirm','mark_verification','reject','verify_location') THEN INSERT INTO public.verification_records(incident_id,actor_id,verification_status,location_verified,notes) VALUES(p_incident_id,auth.uid(),v_incident.verification_status,v_incident.location_verified,p_notes); END IF;
  PERFORM public.log_incident_event(p_incident_id,p_action,p_notes,jsonb_build_object('version',v_incident.version,'changes',p_changes));
  RETURN to_jsonb(v_incident);
END$$;

CREATE FUNCTION public.transition_need(p_need_id uuid,p_version integer,p_status text,p_notes text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_need public.humanitarian_needs;v_incident public.incidents;
BEGIN
  PERFORM public.assert_operator();
  SELECT i.* INTO v_incident FROM public.incidents i JOIN public.humanitarian_needs n ON n.incident_id=i.id WHERE n.id=p_need_id FOR UPDATE OF i;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  SELECT * INTO v_need FROM public.humanitarian_needs WHERE id=p_need_id FOR UPDATE;
  IF v_need.version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
  p_notes:=public.mask_pii(p_notes);
  IF p_status IS NULL OR p_status NOT IN ('OPEN','ACKNOWLEDGED','IN_PROGRESS','RESOLUTION_PENDING','RESOLVED') THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;
  IF p_status='RESOLVED' AND nullif(trim(p_notes),'') IS NULL THEN RAISE EXCEPTION 'NOTES_REQUIRED'; END IF;
  IF v_incident.status='rejected' THEN RAISE EXCEPTION 'INCIDENT_REJECTED'; END IF;
  UPDATE public.humanitarian_needs SET status=p_status,resolution_notes=CASE WHEN p_status='RESOLVED' THEN trim(p_notes) ELSE NULL END,human_edited=true,version=version+1,updated_at=now() WHERE id=p_need_id RETURNING * INTO v_need;
  IF p_status='RESOLVED' THEN INSERT INTO public.resolution_records(incident_id,need_id,actor_id,action,notes) VALUES(v_need.incident_id,p_need_id,auth.uid(),'need_resolved',p_notes); END IF;
  IF NOT EXISTS(SELECT 1 FROM public.humanitarian_needs WHERE incident_id=v_need.incident_id AND status<>'RESOLVED') THEN
    UPDATE public.incidents SET status='resolved',human_edited=true,version=version+1,updated_at=now() WHERE id=v_need.incident_id;
    INSERT INTO public.resolution_records(incident_id,actor_id,action,notes) VALUES(v_need.incident_id,auth.uid(),'incident_resolved',p_notes);
  ELSE UPDATE public.incidents SET status='active',human_edited=true,version=version+1,updated_at=now() WHERE id=v_need.incident_id; END IF;
  PERFORM public.log_incident_event(v_need.incident_id,'need_status_changed',p_notes,jsonb_build_object('need_id',p_need_id,'status',p_status,'version',v_need.version));
  RETURN to_jsonb(v_need);
END$$;

CREATE FUNCTION public.source_location(p_incident_id uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT lower(trim(location)) FROM (
    SELECT reported_location AS location,0 AS rank,created_at FROM public.original_reports WHERE incident_id=p_incident_id AND nullif(trim(reported_location),'') IS NOT NULL
    UNION ALL
    SELECT a.result->>'reported_location',1,a.created_at FROM public.ai_assessments a JOIN public.original_reports r ON r.id=a.report_id WHERE a.incident_id=p_incident_id AND nullif(trim(a.result->>'reported_location'),'') IS NOT NULL AND EXISTS(SELECT 1 FROM public.extracted_evidence e WHERE e.assessment_id=a.id AND e.field IN ('location','reportedLocation') AND e.source IN ('text','transcript') AND position(lower(a.result->>'reported_location') IN lower(e.quote))>0 AND (position(e.quote IN r.original_text)>0 OR EXISTS(SELECT 1 FROM public.media_assets m WHERE m.report_id=r.id AND position(e.quote IN m.transcript)>0)))
  ) source ORDER BY rank,created_at DESC LIMIT 1
$$;
CREATE FUNCTION public.link_duplicate(p_incident_id uuid,p_canonical_id uuid,p_version integer,p_notes text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_incident public.incidents;v_canonical public.incidents;v_location text;v_other_location text;
BEGIN
  PERFORM public.assert_operator();
  p_notes:=public.mask_pii(p_notes);
  IF p_incident_id=p_canonical_id THEN RAISE EXCEPTION 'INVALID_DUPLICATE'; END IF;
  IF nullif(trim(p_notes),'') IS NULL THEN RAISE EXCEPTION 'NOTES_REQUIRED'; END IF;
  PERFORM id FROM public.incidents WHERE id IN (p_incident_id,p_canonical_id) ORDER BY id FOR UPDATE;
  SELECT * INTO v_incident FROM public.incidents WHERE id=p_incident_id;
  SELECT * INTO v_canonical FROM public.incidents WHERE id=p_canonical_id;
  IF v_incident.id IS NULL OR v_canonical.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_incident.version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
  IF v_canonical.canonical_incident_id IS NOT NULL OR v_incident.canonical_incident_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.duplicate_links WHERE canonical_id=p_incident_id) THEN RAISE EXCEPTION 'DUPLICATE_CHAIN'; END IF;
  v_location:=public.source_location(p_incident_id);v_other_location:=public.source_location(p_canonical_id);
  IF v_location IS NULL OR v_other_location IS NULL THEN RAISE EXCEPTION 'LOCATION_REQUIRED'; END IF;
  IF v_location<>v_other_location THEN RAISE EXCEPTION 'LOCATION_CONFLICT'; END IF;
  IF NOT (v_location ~ '(ward|block|sector|street|road|building|gate|jetty)[[:space:]]*[0-9]|[0-9][[:space:]]*(ward|street|road)|वार्ड[[:space:]]*[0-9]|ওয়ার্ড[[:space:]]*[0-9০-৯]' OR (v_location ~ '(school|hospital|bridge|shelter|jetty)' AND cardinality(regexp_split_to_array(v_location,'[[:space:]]+'))>=3)) THEN RAISE EXCEPTION 'LOCATION_NOT_SPECIFIC'; END IF;
  IF v_incident.disaster_domain IS NULL OR v_canonical.disaster_domain IS NULL OR v_incident.disaster_domain<>v_canonical.disaster_domain THEN RAISE EXCEPTION 'DISASTER_CONFLICT'; END IF;
  IF v_incident.status='rejected' OR v_canonical.status='rejected' THEN RAISE EXCEPTION 'INCIDENT_REJECTED'; END IF;
  INSERT INTO public.duplicate_links(incident_id,canonical_id,actor_id,notes) VALUES(p_incident_id,p_canonical_id,auth.uid(),p_notes);
  UPDATE public.humanitarian_needs SET incident_id=p_canonical_id WHERE incident_id=p_incident_id;
  UPDATE public.incidents SET human_edited=true,status=CASE WHEN EXISTS(SELECT 1 FROM public.humanitarian_needs WHERE incident_id=p_canonical_id AND status<>'RESOLVED') THEN 'active' WHEN EXISTS(SELECT 1 FROM public.humanitarian_needs WHERE incident_id=p_canonical_id) THEN 'resolved' ELSE status END,version=version+1,updated_at=now() WHERE id=p_canonical_id RETURNING * INTO v_canonical;
  UPDATE public.incidents SET canonical_incident_id=p_canonical_id,human_edited=true,status=v_canonical.status,verification_status=v_canonical.verification_status,version=version+1,updated_at=now() WHERE id=p_incident_id RETURNING * INTO v_incident;
  PERFORM public.log_incident_event(p_incident_id,'duplicate_linked',p_notes,jsonb_build_object('canonical_id',p_canonical_id,'version',v_incident.version));
  PERFORM public.log_incident_event(p_canonical_id,'duplicate_received',p_notes,jsonb_build_object('incident_id',p_incident_id));
  RETURN to_jsonb(v_incident);
END$$;

CREATE FUNCTION public.claim_processing_job(p_worker_id text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_report public.original_reports;v_job public.processing_jobs;v_media jsonb;
BEGIN
  PERFORM public.assert_service();
  IF nullif(trim(p_worker_id),'') IS NULL OR length(p_worker_id)>160 THEN RAISE EXCEPTION 'INVALID_WORKER'; END IF;
  SELECT r.* INTO v_report FROM public.original_reports r JOIN public.processing_jobs j ON j.report_id=r.id WHERE ((j.state='pending' AND j.available_at<=now()) OR (j.state='processing' AND j.lease_until<now())) AND NOT EXISTS(SELECT 1 FROM public.media_assets m WHERE m.report_id=r.id AND m.status='pending' AND m.uploaded_at IS NULL) ORDER BY j.available_at,j.created_at,j.id LIMIT 1 FOR UPDATE OF r SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO v_job FROM public.processing_jobs WHERE report_id=v_report.id FOR UPDATE;
  IF NOT ((v_job.state='pending' AND v_job.available_at<=now()) OR (v_job.state='processing' AND v_job.lease_until<now())) THEN RETURN NULL; END IF;
  UPDATE public.processing_jobs SET state='processing',attempts=attempts+1,retry_count=retry_count+1,worker_id=p_worker_id,lease_until=now()+interval '120 seconds',updated_at=now() WHERE id=v_job.id RETURNING * INTO v_job;
  UPDATE public.original_reports SET processing_status='processing',error=NULL WHERE id=v_report.id RETURNING * INTO v_report;
  SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.created_at),'[]') INTO v_media FROM public.media_assets m WHERE m.report_id=v_report.id AND m.uploaded_at IS NOT NULL AND m.status<>'rejected';
  RETURN to_jsonb(v_job)||jsonb_build_object('report',to_jsonb(v_report),'media',v_media);
END$$;
CREATE FUNCTION public.heartbeat_processing_job(p_job_id uuid,p_attempt integer,p_worker_id text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM public.assert_service();
  UPDATE public.processing_jobs SET lease_until=now()+interval '120 seconds',updated_at=now() WHERE id=p_job_id AND attempts=p_attempt AND worker_id=p_worker_id AND state='processing' AND lease_until>now();
  RETURN FOUND;
END$$;
CREATE FUNCTION public.update_processed_media(p_job_id uuid,p_attempt integer,p_media_id uuid,p_processed_path text,p_mime text,p_bytes bigint,p_duration_seconds numeric,p_transcript text,p_error text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_report public.original_reports;v_job public.processing_jobs;
BEGIN
  PERFORM public.assert_service();
  SELECT r.* INTO v_report FROM public.original_reports r JOIN public.processing_jobs j ON j.report_id=r.id WHERE j.id=p_job_id FOR UPDATE OF r;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT * INTO v_job FROM public.processing_jobs WHERE id=p_job_id FOR UPDATE;
  IF v_job.attempts IS DISTINCT FROM p_attempt OR v_job.state<>'processing' OR v_job.lease_until IS NULL OR v_job.lease_until<=now() THEN RETURN false; END IF;
  IF p_processed_path IS NOT NULL AND (p_processed_path NOT LIKE v_report.created_by::text||'/'||v_report.id::text||'/%' OR p_processed_path LIKE '%..%') THEN RAISE EXCEPTION 'INVALID_MEDIA_PATH'; END IF;
  UPDATE public.media_assets SET
    processed_path=CASE WHEN status='ready' AND p_processed_path IS NULL THEN processed_path ELSE p_processed_path END,
    mime=CASE WHEN status='ready' AND p_processed_path IS NULL THEN mime ELSE coalesce(p_mime,mime) END,
    bytes=CASE WHEN status='ready' AND p_processed_path IS NULL THEN bytes ELSE coalesce(p_bytes,bytes) END,
    duration_seconds=CASE WHEN status='ready' AND p_processed_path IS NULL THEN duration_seconds ELSE p_duration_seconds END,
    transcript=coalesce(p_transcript,transcript),error=left(p_error,500),
    status=CASE WHEN p_processed_path IS NOT NULL OR status='ready' THEN 'ready' ELSE 'rejected' END,
    updated_at=now() WHERE id=p_media_id AND report_id=v_report.id AND uploaded_at IS NOT NULL AND status<>'rejected';
  RETURN FOUND;
END$$;
CREATE FUNCTION public.finish_processing_job(p_job_id uuid,p_attempt integer,p_result jsonb,p_error text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_report public.original_reports;v_incident public.incidents;v_job public.processing_jobs;v_assessment uuid;v_item jsonb;v_candidates uuid[];
BEGIN
  PERFORM public.assert_service();
  SELECT r.* INTO v_report FROM public.original_reports r JOIN public.processing_jobs j ON j.report_id=r.id WHERE j.id=p_job_id FOR UPDATE OF r;
  IF NOT FOUND THEN RETURN jsonb_build_object('applied',false); END IF;
  SELECT * INTO v_incident FROM public.incidents WHERE id=v_report.incident_id FOR UPDATE;
  SELECT * INTO v_job FROM public.processing_jobs WHERE id=p_job_id FOR UPDATE;
  IF v_job.attempts IS DISTINCT FROM p_attempt OR v_job.state<>'processing' OR v_job.lease_until IS NULL OR v_job.lease_until<=now() THEN RETURN jsonb_build_object('applied',false); END IF;
  IF nullif(trim(p_error),'') IS NOT NULL THEN
    INSERT INTO public.ai_assessments(report_id,incident_id,job_id,attempt,error) VALUES(v_report.id,v_incident.id,p_job_id,p_attempt,left(p_error,500));
    UPDATE public.original_reports SET processing_status='failed',error=left(p_error,500) WHERE id=v_report.id;
    UPDATE public.processing_jobs SET state='failed',last_error=left(p_error,500),lease_until=NULL,updated_at=now() WHERE id=p_job_id;
    PERFORM public.log_incident_event(v_incident.id,'analysis_failed',NULL,jsonb_build_object('report_id',v_report.id,'error',left(p_error,500)));
    RETURN jsonb_build_object('applied',true,'status','failed');
  END IF;
  IF p_result IS NULL OR jsonb_typeof(p_result)<>'object' THEN RAISE EXCEPTION 'INVALID_RESULT'; END IF;
  IF jsonb_typeof(coalesce(p_result->'needs','[]'))<>'array' OR jsonb_array_length(coalesce(p_result->'needs','[]'))>20 OR jsonb_typeof(coalesce(p_result->'evidence','[]'))<>'array' OR jsonb_array_length(coalesce(p_result->'evidence','[]'))>100 THEN RAISE EXCEPTION 'INVALID_RESULT'; END IF;
  INSERT INTO public.ai_assessments(report_id,incident_id,job_id,attempt,result) VALUES(v_report.id,v_incident.id,p_job_id,p_attempt,p_result) RETURNING id INTO v_assessment;
  FOR v_item IN SELECT value FROM jsonb_array_elements(coalesce(p_result->'evidence','[]')) LOOP
    IF nullif(v_item->>'quote','') IS NOT NULL THEN INSERT INTO public.extracted_evidence(incident_id,report_id,assessment_id,field,value,quote,source,at_seconds) VALUES(v_incident.id,v_report.id,v_assessment,coalesce(v_item->>'field','unknown'),CASE WHEN v_item->>'field' IN ('location','reportedLocation') THEN p_result->'reported_location' WHEN v_item->>'field' IN ('people','affectedPeople') THEN p_result->'affected_people' ELSE v_item->'value' END,v_item->>'quote',coalesce(v_item->>'source','text'),coalesce(v_item->>'at_seconds',v_item->>'atSeconds')::numeric); END IF;
  END LOOP;
  IF NOT v_incident.human_edited AND v_incident.verification_status='needs_verification' AND v_incident.status='active' THEN
    UPDATE public.incidents SET title=coalesce(nullif(p_result->>'title',''),title),disaster_domain=p_result->>'disaster_domain',severity=p_result->>'severity',reported_location=coalesce(nullif(trim(p_result->>'reported_location'),''),v_report.reported_location),affected_people=(p_result->>'affected_people')::integer,injuries=p_result->>'injuries',confidence=(p_result->>'confidence')::double precision,explanation=coalesce(p_result->>'explanation','Unknown facts remain unknown.'),flags=ARRAY(SELECT jsonb_array_elements_text(coalesce(p_result->'flags','[]'))),evidence=coalesce(p_result->'evidence','[]'),version=version+1,updated_at=now() WHERE id=v_incident.id;
    DELETE FROM public.humanitarian_needs WHERE incident_id=v_incident.id AND NOT human_edited;
    FOR v_item IN SELECT value FROM jsonb_array_elements(coalesce(p_result->'needs','[]')) LOOP
      INSERT INTO public.humanitarian_needs(incident_id,domain,title,urgency,confidence,explanation,evidence) VALUES(v_incident.id,v_item->>'domain',v_item->>'title',v_item->>'urgency',(v_item->>'confidence')::double precision,coalesce(v_item->>'explanation',''),coalesce(v_item->'evidence','[]'));
    END LOOP;
    DELETE FROM public.resource_suggestions WHERE incident_id=v_incident.id;
    FOR v_item IN SELECT value FROM jsonb_array_elements(coalesce(p_result->'suggestions','[]')) LOOP
      INSERT INTO public.resource_suggestions(incident_id,need_domain,resource,rationale,urgency) VALUES(v_incident.id,v_item->>'need_domain',v_item->>'resource',v_item->>'rationale',v_item->>'urgency');
    END LOOP;
    SELECT coalesce(array_agg(candidate),'{}') INTO v_candidates FROM (SELECT value::uuid AS candidate FROM jsonb_array_elements_text(coalesce(p_result->'duplicate_candidate_ids','[]'))) c WHERE candidate<>v_incident.id AND public.source_location(v_incident.id) IS NOT NULL AND public.source_location(candidate)=public.source_location(v_incident.id);
    UPDATE public.incidents SET duplicate_candidate_ids=v_candidates WHERE id=v_incident.id;
  END IF;
  UPDATE public.original_reports SET processing_status='ready',error=NULL,language=ARRAY(SELECT jsonb_array_elements_text(coalesce(p_result->'language','[]'))),normalized_text=p_result->>'normalized_text' WHERE id=v_report.id;
  UPDATE public.processing_jobs SET state='done',lease_until=NULL,last_error=NULL,updated_at=now() WHERE id=p_job_id;
  PERFORM public.log_incident_event(v_incident.id,'analysis_completed',NULL,jsonb_build_object('report_id',v_report.id,'assessment_id',v_assessment,'human_facts_preserved',v_incident.human_edited));
  RETURN jsonb_build_object('applied',true,'status','ready');
END$$;
CREATE FUNCTION public.retry_processing_job(p_job_id uuid,p_attempt integer,p_error text,p_delay_seconds integer DEFAULT 2) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_report public.original_reports;v_job public.processing_jobs;v_message text:=coalesce(nullif(left(trim(p_error),500),''),'Processing could not complete. Manual review remains available.');
BEGIN
  PERFORM public.assert_service();
  SELECT r.* INTO v_report FROM public.original_reports r JOIN public.processing_jobs j ON j.report_id=r.id WHERE j.id=p_job_id FOR UPDATE OF r;
  IF NOT FOUND THEN RETURN jsonb_build_object('applied',false,'retry',false); END IF;
  SELECT * INTO v_job FROM public.processing_jobs WHERE id=p_job_id FOR UPDATE;
  IF v_job.attempts IS DISTINCT FROM p_attempt OR v_job.state<>'processing' OR v_job.lease_until IS NULL OR v_job.lease_until<=now() THEN RETURN jsonb_build_object('applied',false,'retry',false); END IF;
  IF v_job.retry_count<3 THEN
    UPDATE public.processing_jobs SET state='pending',available_at=now()+make_interval(secs=>greatest(1,least(60,coalesce(p_delay_seconds,2)))),last_error=v_message,lease_until=NULL,worker_id=NULL,updated_at=now() WHERE id=p_job_id;
    UPDATE public.original_reports SET processing_status='queued',error=v_message WHERE id=v_report.id;
    PERFORM public.log_incident_event(v_report.incident_id,'analysis_retry_scheduled',NULL,jsonb_build_object('report_id',v_report.id,'attempt',p_attempt,'retry_count',v_job.retry_count));
    RETURN jsonb_build_object('applied',true,'retry',true);
  END IF;
  UPDATE public.processing_jobs SET state='failed',last_error=v_message,lease_until=NULL,updated_at=now() WHERE id=p_job_id;
  UPDATE public.original_reports SET processing_status='failed',error=v_message WHERE id=v_report.id;
  INSERT INTO public.ai_assessments(report_id,incident_id,job_id,attempt,error) VALUES(v_report.id,v_report.incident_id,p_job_id,p_attempt,v_message);
  PERFORM public.log_incident_event(v_report.incident_id,'analysis_retry_exhausted',NULL,jsonb_build_object('report_id',v_report.id,'attempt',p_attempt));
  RETURN jsonb_build_object('applied',true,'retry',false);
END$$;
CREATE FUNCTION public.reserve_ai_call(p_limit integer) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_count bigint;
BEGIN
  PERFORM public.assert_service();
  IF p_limit IS NULL OR p_limit<1 THEN RAISE EXCEPTION 'AI_BUDGET_LIMIT'; END IF;
  INSERT INTO public.ai_usage(id,count) VALUES('global',1) ON CONFLICT(id) DO UPDATE SET count=ai_usage.count+1,updated_at=now() WHERE ai_usage.count<p_limit RETURNING count INTO v_count;
  IF v_count IS NULL THEN RAISE EXCEPTION 'AI_BUDGET_LIMIT'; END IF;
  RETURN v_count;
END$$;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.original_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.humanitarian_needs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resource_suggestions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.processing_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.extracted_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.incident_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.duplicate_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resolution_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;
CREATE POLICY profile_read ON public.profiles FOR SELECT TO authenticated USING(id=auth.uid() OR public.is_operator());
CREATE POLICY incident_read ON public.incidents FOR SELECT TO authenticated USING(public.can_read_incident(id));
CREATE POLICY report_read ON public.original_reports FOR SELECT TO authenticated USING(public.can_read_report(id));
CREATE POLICY media_read ON public.media_assets FOR SELECT TO authenticated USING(public.can_read_report(report_id));
CREATE POLICY need_read ON public.humanitarian_needs FOR SELECT TO authenticated USING(public.can_read_incident(incident_id));
CREATE POLICY suggestion_read ON public.resource_suggestions FOR SELECT TO authenticated USING(public.can_read_incident(incident_id));
CREATE POLICY assessment_read ON public.ai_assessments FOR SELECT TO authenticated USING(public.is_operator());
CREATE POLICY evidence_read ON public.extracted_evidence FOR SELECT TO authenticated USING(public.can_read_report(report_id));
CREATE POLICY audit_read ON public.incident_audit_logs FOR SELECT TO authenticated USING(public.is_operator());
CREATE POLICY verification_read ON public.verification_records FOR SELECT TO authenticated USING(public.can_read_incident(incident_id));
CREATE POLICY duplicate_read ON public.duplicate_links FOR SELECT TO authenticated USING(public.can_read_incident(incident_id) AND public.can_read_incident(canonical_id));
CREATE POLICY resolution_read ON public.resolution_records FOR SELECT TO authenticated USING(public.can_read_incident(incident_id));

INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types) VALUES
 ('incident-media-raw','incident-media-raw',false,26214400,ARRAY['image/jpeg','image/png','image/webp','video/mp4','video/webm','video/ogg','audio/mpeg','audio/mp4','audio/wav','audio/x-wav','audio/webm','audio/ogg']),
 ('incident-media-processed','incident-media-processed',false,26214400,ARRAY['image/jpeg','image/png','image/webp','video/mp4','audio/mpeg','audio/mp4','audio/wav','audio/ogg'])
ON CONFLICT(id) DO UPDATE SET public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
CREATE FUNCTION public.media_object_allowed(p_bucket text,p_name text,p_write boolean DEFAULT false,p_delete boolean DEFAULT false) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM public.media_assets m WHERE ((p_bucket='incident-media-raw' AND m.storage_path=p_name) OR (p_bucket='incident-media-processed' AND m.processed_path=p_name)) AND CASE WHEN p_write THEN p_bucket='incident-media-raw' AND m.status='pending' AND (m.created_by=auth.uid() OR public.is_operator()) WHEN p_delete THEN p_bucket='incident-media-raw' AND m.status='rejected' AND (m.created_by=auth.uid() OR public.is_operator()) ELSE public.can_read_report(m.report_id) END)
$$;
-- Supabase Storage owns this table and enables RLS during provisioning.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class
    WHERE oid = 'storage.objects'::regclass AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'Supabase Storage must have row level security enabled on storage.objects before installing SAHAY';
  END IF;
END;
$$;
CREATE POLICY sahay_private_media_read ON storage.objects FOR SELECT TO authenticated USING(public.media_object_allowed(bucket_id,name));
CREATE POLICY sahay_raw_media_upload ON storage.objects FOR INSERT TO authenticated WITH CHECK(public.media_object_allowed(bucket_id,name,true));
CREATE POLICY sahay_cancelled_media_delete ON storage.objects FOR DELETE TO authenticated USING(public.media_object_allowed(bucket_id,name,false,true));

CREATE FUNCTION public.dashboard_stats() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public,pg_temp AS $$
  WITH visible AS (SELECT * FROM public.incidents WHERE canonical_incident_id IS NULL),
  visible_needs AS (SELECT n.* FROM public.humanitarian_needs n JOIN visible i ON i.id=n.incident_id)
  SELECT jsonb_build_object(
    'total',(SELECT count(*) FROM visible),
    'totalReported',(SELECT count(*) FROM public.original_reports),
    'active',(SELECT count(*) FROM visible WHERE status='active'),
    'unassessed',(SELECT count(*) FROM visible WHERE status='active' AND severity IS NULL),
    'critical',(SELECT count(*) FROM visible WHERE status='active' AND queue_rank<=1),
    'awaitingVerification',(SELECT count(*) FROM visible WHERE verification_status='needs_verification'),
    'openNeeds',(SELECT count(*) FROM visible_needs n JOIN visible i ON i.id=n.incident_id WHERE n.status<>'RESOLVED' AND i.status='active'),
    'resolved',(SELECT count(*) FROM visible WHERE status='resolved'),
    'severity',coalesce((SELECT jsonb_object_agg(label,count) FROM (SELECT coalesce(severity,'unknown') label,count(*) FROM visible GROUP BY severity) s),'{}'),
    'disasters',coalesce((SELECT jsonb_object_agg(label,count) FROM (SELECT coalesce(disaster_domain,'unknown') label,count(*) FROM visible GROUP BY disaster_domain) d),'{}'),
    'needs',coalesce((SELECT jsonb_object_agg(domain,count) FROM (SELECT domain,count(*) FROM visible_needs GROUP BY domain) n),'{}'))
$$;

-- No table mutation privilege or write policy is granted to authenticated users.
REVOKE ALL ON public.profiles,public.incidents,public.original_reports,public.media_assets,public.humanitarian_needs,public.resource_suggestions,public.processing_jobs,public.ai_assessments,public.extracted_evidence,public.incident_audit_logs,public.verification_records,public.duplicate_links,public.resolution_records,public.rate_limits,public.ai_usage FROM anon,authenticated;
GRANT SELECT ON public.profiles,public.incidents,public.original_reports,public.media_assets,public.humanitarian_needs,public.resource_suggestions,public.ai_assessments,public.extracted_evidence,public.incident_audit_logs,public.verification_records,public.duplicate_links,public.resolution_records TO authenticated;
GRANT ALL ON public.profiles,public.incidents,public.original_reports,public.media_assets,public.humanitarian_needs,public.resource_suggestions,public.processing_jobs,public.ai_assessments,public.extracted_evidence,public.incident_audit_logs,public.verification_records,public.duplicate_links,public.resolution_records,public.rate_limits,public.ai_usage TO service_role;
DO $$DECLARE v_function regprocedure;BEGIN
  FOR v_function IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('handle_new_user','keep_original_report','calculate_queue_rank','set_incident_queue_rank','refresh_need_queue_rank','sync_linked_incident_status','mask_pii','mask_json','is_operator','can_read_report','can_read_incident','assert_operator','assert_service','log_incident_event','admin_set_role','update_profile','submit_report','submit_reports','register_media','finalize_media','cancel_media','retry_report','review_incident','transition_need','source_location','link_duplicate','claim_processing_job','heartbeat_processing_job','update_processed_media','finish_processing_job','retry_processing_job','reserve_ai_call','media_object_allowed','dashboard_stats') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',v_function);
  END LOOP;
END$$;
GRANT EXECUTE ON FUNCTION public.is_operator(),public.can_read_report(uuid),public.can_read_incident(uuid),public.media_object_allowed(text,text,boolean,boolean),public.dashboard_stats(),public.admin_set_role(uuid,text,text),public.update_profile(text),public.submit_report(text,text,text,uuid),public.submit_reports(jsonb),public.register_media(uuid,text,text,text,bigint),public.finalize_media(uuid),public.cancel_media(uuid),public.retry_report(uuid),public.review_incident(uuid,integer,text,jsonb,text),public.transition_need(uuid,integer,text,text),public.link_duplicate(uuid,uuid,integer,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_processing_job(text),public.heartbeat_processing_job(uuid,integer,text),public.update_processed_media(uuid,integer,uuid,text,text,bigint,numeric,text,text),public.finish_processing_job(uuid,integer,jsonb,text),public.retry_processing_job(uuid,integer,text,integer),public.reserve_ai_call(integer) TO service_role;
COMMIT;
