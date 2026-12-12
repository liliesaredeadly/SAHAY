-- UNAPPLIED LOCAL REVIEW PROPOSAL: revised queue/settings/resource audit
-- Not in supabase/migrations; not approved for hosted execution. See README.md.

BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';

CREATE FUNCTION public.validate_review_queue_query(p_query jsonb) RETURNS void
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=public,pg_temp AS $$
BEGIN
 IF jsonb_typeof(p_query) IS DISTINCT FROM 'object' OR octet_length(p_query::text)>2000 THEN RAISE EXCEPTION 'INVALID_QUEUE_QUERY'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_each(p_query) t WHERE t.key NOT IN ('q','filter','need','laneNeed','status','from','to','verified') OR jsonb_typeof(t.value) IS DISTINCT FROM CASE WHEN t.key='verified' THEN 'boolean' ELSE 'string' END)
  OR length(coalesce(p_query->>'q',''))>200
  OR coalesce(p_query->>'filter','all') NOT IN ('all','critical','verification','unassessed')
  OR coalesce(p_query->>'status','all') NOT IN ('all','active','resolved','rejected')
  OR EXISTS(SELECT 1 FROM jsonb_each_text(p_query) t WHERE t.key IN ('need','laneNeed') AND t.value NOT IN ('food_water','rescue_evacuation','medical','life_safety','shelter','missing_persons','vulnerable_population','utilities','sanitation','other'))
  OR EXISTS(SELECT 1 FROM jsonb_each_text(p_query) t WHERE t.key IN ('from','to') AND t.value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
 THEN RAISE EXCEPTION 'INVALID_QUEUE_QUERY'; END IF;
 IF (p_query ? 'from' AND NOT isfinite((p_query->>'from')::date)) OR (p_query ? 'to' AND NOT isfinite((p_query->>'to')::date))
  OR (p_query ? 'from' AND p_query ? 'to' AND (p_query->>'from')::date>(p_query->>'to')::date) THEN RAISE EXCEPTION 'INVALID_QUEUE_QUERY'; END IF;
EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN RAISE EXCEPTION 'INVALID_QUEUE_QUERY';
END$$;
REVOKE ALL ON FUNCTION public.validate_review_queue_query(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.validate_review_queue_query(jsonb) TO authenticated;

-- ID selection stays under the caller's RLS. Hydration must use a second ordinary
-- SELECT so filtering a need never removes the incident's other needs/evidence.
CREATE FUNCTION public.review_queue_ids(p_query jsonb DEFAULT '{}',p_cursor jsonb DEFAULT NULL,p_limit integer DEFAULT 100,p_ids uuid[] DEFAULT NULL)
RETURNS TABLE(id uuid,status text,queue_rank integer,created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE term text:=trim(coalesce(p_query->>'q','')); lane text:=coalesce(p_query->>'filter','all');
BEGIN
 PERFORM public.validate_review_queue_query(p_query);
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 101 OR (p_ids IS NOT NULL AND (cardinality(p_ids)>100 OR array_position(p_ids,NULL) IS NOT NULL)) THEN RAISE EXCEPTION 'INVALID_QUEUE_QUERY'; END IF;
 IF p_cursor IS NOT NULL THEN
  IF jsonb_typeof(p_cursor) IS DISTINCT FROM 'object' OR octet_length(p_cursor::text)>1000 THEN RAISE EXCEPTION 'INVALID_QUEUE_CURSOR'; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(p_cursor))<>4
   OR EXISTS(SELECT 1 FROM jsonb_each(p_cursor) t WHERE t.key NOT IN ('id','status','queue_rank','created_at') OR jsonb_typeof(t.value) IS DISTINCT FROM CASE WHEN t.key='queue_rank' THEN 'number' ELSE 'string' END)
   OR (p_cursor->>'status') NOT IN ('active','resolved','rejected') OR (p_cursor->>'queue_rank') !~ '^[0-5]$'
   OR (p_cursor->>'created_at') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})$'
  THEN RAISE EXCEPTION 'INVALID_QUEUE_CURSOR'; END IF;
  BEGIN PERFORM (p_cursor->>'id')::uuid,(p_cursor->>'created_at')::timestamptz;
  EXCEPTION WHEN invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow THEN RAISE EXCEPTION 'INVALID_QUEUE_CURSOR'; END;
 END IF;
 RETURN QUERY SELECT i.id,i.status,i.queue_rank,i.created_at FROM public.incidents i
 WHERE i.canonical_incident_id IS NULL AND (p_ids IS NULL OR i.id=ANY(p_ids))
 AND (coalesce(p_query->>'status','all')='all' OR i.status=p_query->>'status')
 AND (lane='all' OR (i.status='active' AND CASE lane WHEN 'critical' THEN i.queue_rank<=1 WHEN 'verification' THEN i.verification_status='needs_verification' ELSE i.severity IS NULL END))
 AND (NOT coalesce((p_query->>'verified')::boolean,false) OR (i.location_verified AND i.latitude IS NOT NULL AND i.longitude IS NOT NULL))
 AND (NOT p_query ? 'from' OR i.updated_at >= ((p_query->>'from')::date::timestamp AT TIME ZONE 'UTC'))
 AND (NOT p_query ? 'to' OR i.updated_at < (((p_query->>'to')::date+1)::timestamp AT TIME ZONE 'UTC'))
 AND (NOT p_query ? 'need' OR EXISTS(SELECT 1 FROM public.humanitarian_needs n WHERE n.incident_id=i.id AND n.domain=p_query->>'need' AND (coalesce(p_query->>'status','all')<>'active' OR n.status<>'RESOLVED')))
 AND (NOT p_query ? 'laneNeed' OR EXISTS(SELECT 1 FROM public.humanitarian_needs n WHERE n.incident_id=i.id AND n.domain=p_query->>'laneNeed' AND n.status<>'RESOLVED'))
 AND (term='' OR position(lower(term) IN lower(i.title||' '||coalesce(i.reported_location,'')))>0
  OR EXISTS(SELECT 1 FROM public.original_reports r JOIN public.incidents source ON source.id=r.incident_id WHERE (source.id=i.id OR source.canonical_incident_id=i.id) AND position(lower(term) IN lower(r.original_text||' '||coalesce(r.reported_location,'')))>0)
  OR EXISTS(SELECT 1 FROM public.humanitarian_needs n WHERE n.incident_id=i.id AND position(lower(term) IN lower(n.title||' '||replace(n.domain,'_',' ')))>0))
 AND (p_cursor IS NULL OR i.status>p_cursor->>'status'
  OR (i.status=p_cursor->>'status' AND i.queue_rank>(p_cursor->>'queue_rank')::integer)
  OR (i.status=p_cursor->>'status' AND i.queue_rank=(p_cursor->>'queue_rank')::integer AND (i.created_at<(p_cursor->>'created_at')::timestamptz OR (i.created_at=(p_cursor->>'created_at')::timestamptz AND i.id<(p_cursor->>'id')::uuid))))
 ORDER BY i.status,i.queue_rank,i.created_at DESC,i.id DESC LIMIT p_limit;
END$$;
REVOKE ALL ON FUNCTION public.review_queue_ids(jsonb,jsonb,integer,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.review_queue_ids(jsonb,jsonb,integer,uuid[]) TO authenticated;

CREATE TABLE public.review_waiting_settings (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), thresholds jsonb NOT NULL DEFAULT '{}',
 version integer NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.review_waiting_settings DEFAULT VALUES;
ALTER TABLE public.review_waiting_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.review_waiting_settings FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON TABLE public.review_waiting_settings TO authenticated;
CREATE POLICY staff_waiting_settings ON public.review_waiting_settings FOR SELECT TO authenticated
 USING(EXISTS(SELECT 1 FROM public.profiles WHERE profiles.id=auth.uid() AND role IN ('operator','administrator','field_viewer')));
CREATE FUNCTION public.save_review_waiting_policy(p_thresholds jsonb,p_notes text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE answer jsonb; previous jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND role='administrator') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF nullif(trim(p_notes),'') IS NULL OR length(p_notes)>2000 THEN RAISE EXCEPTION 'NOTES_REQUIRED'; END IF;
 IF jsonb_typeof(p_thresholds) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'INVALID_THRESHOLDS'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_each(p_thresholds) t WHERE t.key NOT IN ('S0','S1','S2','S3','S4','unknown') OR jsonb_typeof(t.value)<>'number' OR t.value::text !~ '^[0-9]+$' OR (t.value::text)::numeric NOT BETWEEN 1 AND 10080) THEN RAISE EXCEPTION 'INVALID_THRESHOLDS'; END IF;
 SELECT thresholds INTO previous FROM public.review_waiting_settings WHERE singleton IS TRUE FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'REVIEW_WAITING_SETTINGS_MISSING'; END IF;
 UPDATE public.review_waiting_settings SET thresholds=p_thresholds,version=version+1,updated_at=now() WHERE singleton IS TRUE RETURNING to_jsonb(review_waiting_settings) INTO answer;
 IF NOT FOUND THEN RAISE EXCEPTION 'REVIEW_WAITING_SETTINGS_MISSING'; END IF;
 PERFORM public.log_incident_event(NULL,'waiting_policy_changed',public.mask_pii(p_notes),jsonb_build_object('previous_thresholds',previous,'thresholds',p_thresholds,'version',answer->'version'));
 RETURN answer;
END$$;
CREATE FUNCTION public.record_review_export(p_scope jsonb,p_rows integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM public.assert_operator();
 PERFORM public.validate_review_queue_query(p_scope);
 IF p_rows IS NULL OR p_rows NOT BETWEEN 0 AND 1000 THEN RAISE EXCEPTION 'INVALID_EXPORT'; END IF;
 -- Search text may contain personal data: record only the presence of a search.
 PERFORM public.log_incident_event(NULL,'queue_exported',NULL,jsonb_build_object('rows',p_rows,'searched',coalesce(p_scope->>'q','')<>'','filter',p_scope->>'filter','status',p_scope->>'status','need',p_scope->>'need','laneNeed',p_scope->>'laneNeed','from',p_scope->>'from','to',p_scope->>'to','verified',p_scope->'verified'));
END$$;
REVOKE ALL ON FUNCTION public.save_review_waiting_policy(jsonb,text),public.record_review_export(jsonb,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.save_review_waiting_policy(jsonb,text),public.record_review_export(jsonb,integer) TO authenticated;

CREATE FUNCTION public.review_linked_source_heads(p_ids uuid[])
RETURNS TABLE(canonical_id uuid,source_ids uuid[],has_more boolean)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=public,pg_temp AS $$
BEGIN
 IF p_ids IS NULL OR cardinality(p_ids)>100 THEN RAISE EXCEPTION 'INVALID_SOURCE_QUERY'; END IF;
 RETURN QUERY SELECT i.id,ARRAY(SELECT child.id FROM public.incidents child WHERE child.canonical_incident_id=i.id ORDER BY child.id LIMIT 5),
 EXISTS(SELECT 1 FROM public.incidents child WHERE child.canonical_incident_id=i.id ORDER BY child.id OFFSET 5 LIMIT 1)
 FROM public.incidents i WHERE i.id=ANY(p_ids) AND i.canonical_incident_id IS NULL;
END$$;
CREATE FUNCTION public.review_linked_source_page(p_incident_id uuid,p_after uuid DEFAULT NULL,p_limit integer DEFAULT 21)
RETURNS TABLE(id uuid)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=public,pg_temp AS $$
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 21 THEN RAISE EXCEPTION 'INVALID_SOURCE_QUERY'; END IF;
 RETURN QUERY SELECT child.id FROM public.incidents child WHERE child.canonical_incident_id=p_incident_id
 AND (p_after IS NULL OR child.id>p_after) ORDER BY child.id LIMIT p_limit;
END$$;
CREATE FUNCTION public.review_audit_page(p_incident_id uuid,p_before_at timestamptz DEFAULT NULL,p_before_id uuid DEFAULT NULL,p_limit integer DEFAULT 101)
RETURNS SETOF public.incident_audit_logs
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE canonical uuid;
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 101 OR ((p_before_at IS NULL)<>(p_before_id IS NULL)) THEN RAISE EXCEPTION 'INVALID_AUDIT_QUERY'; END IF;
 SELECT coalesce(i.canonical_incident_id,i.id) INTO canonical FROM public.incidents i WHERE i.id=p_incident_id;
 IF canonical IS NULL THEN RETURN; END IF;
 RETURN QUERY SELECT a.* FROM public.incident_audit_logs a
 WHERE (a.incident_id=canonical OR EXISTS(SELECT 1 FROM public.incidents source WHERE source.id=a.incident_id AND source.canonical_incident_id=canonical))
 AND (p_before_at IS NULL OR a.created_at<p_before_at OR (a.created_at=p_before_at AND a.id<p_before_id))
 ORDER BY a.created_at DESC,a.id DESC LIMIT p_limit;
END$$;
CREATE FUNCTION public.incident_resource_page(p_incident_id uuid,p_page integer DEFAULT 0) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE answer jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_operator() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_page IS NULL OR p_page NOT BETWEEN 0 AND 100000 THEN RAISE EXCEPTION 'INVALID_RESOURCE_PAGE'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.incidents WHERE id=p_incident_id AND canonical_incident_id IS NULL) THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
 WITH resource_page AS (
  SELECT r.* FROM public.response_resources r WHERE EXISTS(SELECT 1 FROM public.humanitarian_needs n WHERE n.incident_id=p_incident_id AND n.status<>'RESOLVED' AND n.domain=r.need_domain)
  ORDER BY r.name,r.base,r.id LIMIT 51 OFFSET p_page::bigint*50
 ), hold_page AS (
  SELECT a.id,a.resource_id,a.need_id,a.quantity,r.name,r.unit,a.approved_at
  FROM public.response_reservations a JOIN public.response_resources r ON r.id=a.resource_id WHERE a.incident_id=p_incident_id AND a.released_at IS NULL
  ORDER BY a.approved_at,a.id LIMIT 51 OFFSET p_page::bigint*50
 )
 SELECT jsonb_build_object('resources',coalesce((SELECT jsonb_agg(to_jsonb(r)-'checked_by') FROM (SELECT * FROM resource_page ORDER BY name,base,id LIMIT 50) r),'[]'::jsonb),
 'reservations',coalesce((SELECT jsonb_agg(to_jsonb(h)) FROM (SELECT * FROM hold_page ORDER BY approved_at,id LIMIT 50) h),'[]'::jsonb),
 'hasMore',(SELECT count(*)>50 FROM resource_page) OR (SELECT count(*)>50 FROM hold_page)) INTO answer;
 RETURN answer;
END$$;
-- Preserve the existing incident_resource_plan definition, security mode, owner,
-- grants, complete arrays and return shape. New clients use incident_resource_page.
REVOKE ALL ON FUNCTION public.review_linked_source_heads(uuid[]),public.review_linked_source_page(uuid,uuid,integer),public.review_audit_page(uuid,timestamptz,uuid,integer),public.incident_resource_page(uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.review_linked_source_heads(uuid[]),public.review_linked_source_page(uuid,uuid,integer),public.review_audit_page(uuid,timestamptz,uuid,integer),public.incident_resource_page(uuid,integer) TO authenticated;
CREATE OR REPLACE FUNCTION public.record_resource_capacity(p_id uuid,p_version integer,p_details jsonb,p_capacity integer,p_notes text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE item public.response_resources; previous_capacity integer; previous_reserved integer;
BEGIN
  PERFORM public.assert_operator();
  IF p_capacity IS NULL OR p_capacity NOT BETWEEN 0 AND 1000000 OR length(coalesce(p_notes,''))>2000 OR length(trim(coalesce(p_notes,''))) NOT BETWEEN 3 AND 2000 THEN
    RAISE EXCEPTION 'INVALID_CAPACITY_OR_NOTES';
  END IF;
  IF p_id IS NULL THEN
    IF p_version IS NOT NULL OR p_details IS NULL THEN RAISE EXCEPTION 'INVALID_RESOURCE'; END IF;
    p_details := public.mask_json(p_details);
    INSERT INTO public.response_resources(kind,name,need_domain,base,unit,capacity,checked_by)
      VALUES(p_details->>'kind',trim(p_details->>'name'),p_details->>'needDomain',trim(p_details->>'base'),trim(p_details->>'unit'),p_capacity,auth.uid())
      RETURNING * INTO item;
  ELSE
    SELECT * INTO item FROM public.response_resources WHERE id=p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
    IF p_version IS DISTINCT FROM item.version THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
    IF p_capacity<item.reserved THEN RAISE EXCEPTION 'CAPACITY_RESERVED'; END IF;
    previous_capacity:=item.capacity;previous_reserved:=item.reserved;
    UPDATE public.response_resources SET capacity=p_capacity,checked_by=auth.uid(),checked_at=now(),version=version+1
      WHERE id=p_id RETURNING * INTO item;
  END IF;
  INSERT INTO public.incident_audit_logs(incident_id,actor_id,actor_role,action,notes,detail)
  VALUES(NULL,auth.uid(),(SELECT role FROM public.profiles WHERE id=auth.uid()),'resource_capacity_recorded',nullif(trim(public.mask_pii(p_notes)),''),
    jsonb_build_object('resource_id',item.id,'previous_capacity',previous_capacity,'previous_reserved',previous_reserved,'capacity',item.capacity,'reserved',item.reserved,'version',item.version,'resource_created',p_id IS NULL));
  RETURN to_jsonb(item);
END$$;

CREATE FUNCTION public.review_operations_audit_page(p_resource_id uuid DEFAULT NULL,p_scope text DEFAULT 'resources',p_before_at timestamptz DEFAULT NULL,p_before_id uuid DEFAULT NULL,p_limit integer DEFAULT 101)
RETURNS SETOF public.incident_audit_logs
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=public,pg_temp AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_operator() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_scope IS NULL OR p_scope NOT IN ('resources','settings') OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 101 OR ((p_before_at IS NULL)<>(p_before_id IS NULL)) THEN RAISE EXCEPTION 'INVALID_AUDIT_QUERY'; END IF;
 RETURN QUERY SELECT a.* FROM public.incident_audit_logs a WHERE a.incident_id IS NULL
 AND ((p_scope='resources' AND a.action='resource_capacity_recorded' AND (p_resource_id IS NULL OR a.detail->>'resource_id'=p_resource_id::text))
 OR (p_scope='settings' AND p_resource_id IS NULL AND a.action IN ('waiting_policy_changed','queue_exported')))
 AND (p_before_at IS NULL OR a.created_at<p_before_at OR (a.created_at=p_before_at AND a.id<p_before_id))
 ORDER BY a.created_at DESC,a.id DESC LIMIT p_limit;
END$$;
REVOKE ALL ON FUNCTION public.review_operations_audit_page(uuid,text,timestamptz,uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.review_operations_audit_page(uuid,text,timestamptz,uuid,integer) TO authenticated;
-- Optional audit indexes are proposed separately in 04_review_audit_indexes.sql.
NOTIFY pgrst,'reload schema';
COMMIT;
