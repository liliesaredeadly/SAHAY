BEGIN;

ALTER TABLE public.incidents
  ADD COLUMN response_stage text CHECK (response_stage IN ('assigned','in_progress')),
  ADD COLUMN escalated_at timestamptz;

CREATE TABLE public.response_resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('team','supply','equipment')),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  need_domain text NOT NULL CHECK (need_domain IN ('food_water','rescue_evacuation','medical','life_safety','shelter','missing_persons','vulnerable_population','utilities','sanitation','other')),
  base text NOT NULL CHECK (length(trim(base)) BETWEEN 1 AND 160),
  unit text NOT NULL CHECK (length(trim(unit)) BETWEEN 1 AND 40),
  capacity integer NOT NULL CHECK (capacity BETWEEN 0 AND 1000000),
  reserved integer NOT NULL DEFAULT 0 CHECK (reserved BETWEEN 0 AND capacity),
  available integer GENERATED ALWAYS AS (capacity-reserved) STORED,
  version integer NOT NULL DEFAULT 1,
  checked_at timestamptz NOT NULL DEFAULT now(),
  checked_by uuid NOT NULL REFERENCES public.profiles(id)
);
CREATE UNIQUE INDEX response_resource_identity ON public.response_resources
  (kind,need_domain,lower(name),lower(base),lower(unit));

CREATE TABLE public.response_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id uuid NOT NULL REFERENCES public.incidents(id) ON DELETE CASCADE,
  need_id uuid NOT NULL REFERENCES public.humanitarian_needs(id) ON DELETE CASCADE,
  resource_id uuid NOT NULL REFERENCES public.response_resources(id),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 1000000),
  approved_by uuid NOT NULL REFERENCES public.profiles(id),
  approved_at timestamptz NOT NULL DEFAULT now(),
  released_at timestamptz
);
CREATE UNIQUE INDEX one_active_reservation_per_need ON public.response_reservations(need_id,resource_id) WHERE released_at IS NULL;
CREATE INDEX active_incident_reservations ON public.response_reservations(incident_id,resource_id) WHERE released_at IS NULL;

ALTER TABLE public.response_resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.response_reservations ENABLE ROW LEVEL SECURITY;
CREATE POLICY read_response_resources ON public.response_resources FOR SELECT TO authenticated USING (public.is_operator());
CREATE POLICY read_response_reservations ON public.response_reservations FOR SELECT TO authenticated USING (public.is_operator());
REVOKE ALL ON public.response_resources,public.response_reservations FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.response_resources,public.response_reservations TO authenticated;

CREATE FUNCTION public.record_resource_capacity(p_id uuid,p_version integer,p_details jsonb,p_capacity integer,p_notes text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE item public.response_resources;
BEGIN
  PERFORM public.assert_operator();
  IF p_capacity IS NULL OR p_capacity NOT BETWEEN 0 AND 1000000 OR length(trim(coalesce(p_notes,''))) NOT BETWEEN 3 AND 2000 THEN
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
    UPDATE public.response_resources SET capacity=p_capacity,checked_by=auth.uid(),checked_at=now(),version=version+1
      WHERE id=p_id RETURNING * INTO item;
  END IF;
  PERFORM public.log_incident_event(NULL,'resource_capacity_recorded',p_notes,
    jsonb_build_object('resource_id',item.id,'capacity',item.capacity,'reserved',item.reserved,'version',item.version));
  RETURN to_jsonb(item);
END$$;

-- Called with the owning incident locked. Lock inventory in a stable order when returning several holds.
CREATE FUNCTION public.release_response_holds(p_incident uuid,p_need uuid,p_reservation uuid,p_reason text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE hold public.response_reservations; item public.response_resources; total integer:=0;
BEGIN
  FOR hold IN SELECT * FROM public.response_reservations WHERE incident_id=p_incident AND released_at IS NULL
    AND (p_need IS NULL OR need_id=p_need) AND (p_reservation IS NULL OR id=p_reservation) ORDER BY resource_id,id FOR UPDATE LOOP
    UPDATE public.response_resources SET reserved=reserved-hold.quantity,version=version+1 WHERE id=hold.resource_id RETURNING * INTO item;
    UPDATE public.response_reservations SET released_at=now() WHERE id=hold.id;
    PERFORM public.log_incident_event(p_incident,'reservation_released',p_reason,
      jsonb_build_object('reservation_id',hold.id,'resource_id',hold.resource_id,'resource',item.name,'unit',item.unit,'need_id',hold.need_id,'quantity',hold.quantity));
    total:=total+1;
  END LOOP;
  IF total>0 AND NOT EXISTS(SELECT 1 FROM public.response_reservations WHERE incident_id=p_incident AND released_at IS NULL) THEN
    UPDATE public.incidents SET response_stage=NULL WHERE id=p_incident;
  END IF;
  RETURN total;
END$$;

CREATE FUNCTION public.release_closed_need_holds() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NEW.incident_id<>OLD.incident_id THEN
    PERFORM public.release_response_holds(OLD.incident_id,OLD.id,NULL,'Source linked to a canonical incident. Reassess the reservation there.');
  ELSIF NEW.status='RESOLVED' AND OLD.status<>'RESOLVED' THEN
    PERFORM public.release_response_holds(OLD.incident_id,OLD.id,NULL,'Need resolved. Planning capacity released.');
  END IF;
  RETURN NEW;
END$$;
CREATE TRIGGER release_closed_need_holds AFTER UPDATE OF incident_id,status ON public.humanitarian_needs
  FOR EACH ROW EXECUTE FUNCTION public.release_closed_need_holds();

-- A project administrator deleting a reporter can cascade away incidents and their needs.
CREATE FUNCTION public.return_deleted_reservation() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  UPDATE public.response_resources SET reserved=reserved-OLD.quantity,version=version+1 WHERE id=OLD.resource_id;
  RETURN OLD;
END$$;
CREATE TRIGGER return_deleted_reservation AFTER DELETE ON public.response_reservations
  FOR EACH ROW WHEN (OLD.released_at IS NULL) EXECUTE FUNCTION public.return_deleted_reservation();

-- Preserve the original review, need and immutable evidence routines behind the same versioned entry point.
ALTER FUNCTION public.review_incident(uuid,integer,text,jsonb,text) RENAME TO review_incident_assessment;
REVOKE ALL ON FUNCTION public.review_incident_assessment(uuid,integer,text,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.review_incident(p_incident_id uuid,p_version integer,p_action text,p_changes jsonb,p_notes text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE incident public.incidents; item public.response_resources; need public.humanitarian_needs;
  amount integer; hold_id uuid; released integer;
BEGIN
  PERFORM public.assert_operator();
  SELECT * INTO incident FROM public.incidents WHERE id=p_incident_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF incident.canonical_incident_id IS NOT NULL THEN RAISE EXCEPTION 'CANONICAL_LINK_CONFLICT'; END IF;
  IF incident.version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
  IF p_action IS NULL THEN RAISE EXCEPTION 'INVALID_ACTION'; END IF;
  IF incident.status='rejected' AND p_action<>'reopen' THEN RAISE EXCEPTION 'REOPEN_REQUIRED'; END IF;
  IF incident.status='resolved' AND p_action NOT IN ('reopen','edit','resolve','verify_location') THEN RAISE EXCEPTION 'REOPEN_REQUIRED'; END IF;
  IF incident.status='active' AND p_action='reopen' THEN RAISE EXCEPTION 'INCIDENT_ALREADY_OPEN'; END IF;
  IF p_action IN ('edit','reject','mark_verification') THEN
    PERFORM public.release_response_holds(p_incident_id,NULL,NULL,'Assessment changed. Reassess resource reservations.');
  END IF;
  IF p_action NOT IN ('approve_resource','release_resource','start_response','escalate') THEN
    RETURN public.review_incident_assessment(p_incident_id,p_version,p_action,p_changes,p_notes);
  END IF;
  IF length(trim(coalesce(p_notes,''))) NOT BETWEEN 3 AND 2000 THEN RAISE EXCEPTION 'NOTES_REQUIRED'; END IF;
  IF p_action='approve_resource' THEN
    IF incident.verification_status<>'confirmed' THEN RAISE EXCEPTION 'VERIFICATION_REQUIRED'; END IF;
    SELECT * INTO need FROM public.humanitarian_needs WHERE id=(p_changes->>'needId')::uuid AND incident_id=p_incident_id;
    IF NOT FOUND OR need.status='RESOLVED' THEN RAISE EXCEPTION 'OPEN_NEED_REQUIRED'; END IF;
    amount := (p_changes->>'quantity')::integer;
    IF amount IS NULL OR amount NOT BETWEEN 1 AND 1000000 THEN RAISE EXCEPTION 'INVALID_QUANTITY'; END IF;
    SELECT * INTO item FROM public.response_resources WHERE id=(p_changes->>'resourceId')::uuid FOR UPDATE;
    IF NOT FOUND OR item.need_domain<>need.domain THEN RAISE EXCEPTION 'CAPABILITY_MISMATCH'; END IF;
    IF EXISTS(SELECT 1 FROM public.response_reservations WHERE need_id=need.id AND resource_id=item.id AND released_at IS NULL) THEN
      RAISE EXCEPTION 'ALREADY_RESERVED';
    END IF;
    IF item.available<amount THEN RAISE EXCEPTION 'INSUFFICIENT_CAPACITY'; END IF;
    UPDATE public.response_resources SET reserved=reserved+amount,version=version+1 WHERE id=item.id;
    INSERT INTO public.response_reservations(incident_id,need_id,resource_id,quantity,approved_by)
      VALUES(p_incident_id,need.id,item.id,amount,auth.uid()) RETURNING id INTO hold_id;
    UPDATE public.incidents SET response_stage=coalesce(response_stage,'assigned') WHERE id=p_incident_id;
    p_changes:=jsonb_build_object('reservation_id',hold_id,'resource_id',item.id,'resource',item.name,'unit',item.unit,'need_id',need.id,'quantity',amount);
  ELSIF p_action='release_resource' THEN
    hold_id := (p_changes->>'reservationId')::uuid;
    IF hold_id IS NULL THEN RAISE EXCEPTION 'RESERVATION_REQUIRED'; END IF;
    released:=public.release_response_holds(p_incident_id,NULL,hold_id,p_notes);
    IF released<>1 THEN RAISE EXCEPTION 'RESERVATION_UNAVAILABLE'; END IF;
    p_changes:=jsonb_build_object('reservation_id',hold_id);
  ELSIF p_action='start_response' THEN
    IF incident.response_stage IS DISTINCT FROM 'assigned' THEN RAISE EXCEPTION 'ASSIGNMENT_REQUIRED'; END IF;
    UPDATE public.incidents SET response_stage='in_progress' WHERE id=p_incident_id;
  ELSIF p_action='escalate' THEN
    UPDATE public.incidents SET escalated_at=now() WHERE id=p_incident_id;
  END IF;
  UPDATE public.incidents SET version=version+1,updated_at=now() WHERE id=p_incident_id RETURNING * INTO incident;
  IF p_action<>'release_resource' THEN
    PERFORM public.log_incident_event(p_incident_id,p_action,p_notes,coalesce(p_changes,'{}')||jsonb_build_object('version',incident.version));
  END IF;
  RETURN to_jsonb(incident);
END$$;

CREATE FUNCTION public.log_processing_start() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM public.log_incident_event(NEW.incident_id,'processing_started',NULL,jsonb_build_object('report_id',NEW.id));
  RETURN NEW;
END$$;
CREATE TRIGGER report_processing_started AFTER UPDATE OF processing_status ON public.original_reports
  FOR EACH ROW WHEN (NEW.processing_status='processing' AND OLD.processing_status IS DISTINCT FROM NEW.processing_status)
  EXECUTE FUNCTION public.log_processing_start();

CREATE FUNCTION public.incident_resource_plan(p_incident_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM public.assert_operator();
  IF NOT EXISTS(SELECT 1 FROM public.incidents WHERE id=p_incident_id AND canonical_incident_id IS NULL) THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  RETURN jsonb_build_object('resources',coalesce((
    SELECT jsonb_agg(to_jsonb(r)-'checked_by' ORDER BY r.name,r.base,r.id) FROM public.response_resources r
    WHERE EXISTS(SELECT 1 FROM public.humanitarian_needs n WHERE n.incident_id=p_incident_id AND n.status<>'RESOLVED' AND n.domain=r.need_domain)
  ),'[]'::jsonb),'reservations',coalesce((
    SELECT jsonb_agg(jsonb_build_object('id',a.id,'resource_id',a.resource_id,'need_id',a.need_id,'quantity',a.quantity,
      'name',r.name,'unit',r.unit,'approved_at',a.approved_at) ORDER BY a.approved_at,a.id)
    FROM public.response_reservations a JOIN public.response_resources r ON r.id=a.resource_id WHERE a.incident_id=p_incident_id AND a.released_at IS NULL
  ),'[]'::jsonb));
END$$;

REVOKE ALL ON FUNCTION public.record_resource_capacity(uuid,integer,jsonb,integer,text),public.release_response_holds(uuid,uuid,uuid,text),
  public.release_closed_need_holds(),public.return_deleted_reservation(),public.log_processing_start(),public.incident_resource_plan(uuid),public.review_incident(uuid,integer,text,jsonb,text)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_resource_capacity(uuid,integer,jsonb,integer,text),public.incident_resource_plan(uuid),
  public.review_incident(uuid,integer,text,jsonb,text) TO authenticated;
COMMIT;
