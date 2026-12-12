BEGIN;

ALTER TABLE public.profiles ADD COLUMN control_room_requested_at timestamptz;

CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  INSERT INTO public.profiles(id, display_name, role, control_room_requested_at)
  VALUES (NEW.id, coalesce(nullif(left(NEW.raw_user_meta_data->>'display_name', 80), ''), 'Citizen'),
    'citizen', CASE WHEN NEW.raw_user_meta_data->>'registration_workspace' = 'control_room' THEN now() END);
  RETURN NEW;
END$$;

UPDATE public.profiles p SET control_room_requested_at=p.created_at
FROM auth.users u WHERE u.id=p.id AND p.role='citizen'
  AND u.raw_user_meta_data->>'registration_workspace'='control_room';

CREATE FUNCTION public.close_granted_staff_request() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  NEW.control_room_requested_at := NULL;
  RETURN NEW;
END$$;
CREATE TRIGGER close_granted_staff_request BEFORE UPDATE OF role ON public.profiles
FOR EACH ROW WHEN (NEW.role IN ('operator','administrator') AND NEW.control_room_requested_at IS NOT NULL)
EXECUTE FUNCTION public.close_granted_staff_request();
REVOKE ALL ON FUNCTION public.close_granted_staff_request() FROM PUBLIC;

CREATE FUNCTION public.approve_control_room_request(p_user_id uuid, p_notes text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id=auth.uid() AND role='administrator') THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM public.profiles WHERE id=p_user_id AND role='citizen'
    AND control_room_requested_at IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This request is no longer pending'; END IF;
  PERFORM public.admin_set_role(p_user_id, 'operator', p_notes);
END$$;
REVOKE ALL ON FUNCTION public.approve_control_room_request(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.approve_control_room_request(uuid,text) TO authenticated;

CREATE INDEX incidents_verified_nearby ON public.incidents(latitude)
WHERE status='active' AND verification_status='confirmed' AND location_verified AND canonical_incident_id IS NULL;

-- Publish only categorical summaries. Existing report, incident and media policies still apply.
CREATE FUNCTION public.nearby_citizen_reports(p_latitude double precision, p_longitude double precision)
RETURNS TABLE(category text, severity text, distance_band integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  lat double precision := round(p_latitude::numeric, 2)::double precision;
  lon double precision := round(p_longitude::numeric, 2)::double precision;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE='42501'; END IF;
  IF p_latitude IS NULL OR p_longitude IS NULL OR p_latitude NOT BETWEEN -90 AND 90
     OR p_longitude NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Invalid coordinates' USING ERRCODE='22023';
  END IF;
  RETURN QUERY
  WITH candidates AS (
    SELECT i.id, i.disaster_domain, i.severity, i.updated_at,
      12742 * asin(sqrt(least(1.0, power(sin(radians(i.latitude-lat)/2), 2)
        + cos(radians(lat))*cos(radians(i.latitude))*power(sin(radians(i.longitude-lon)/2), 2)))) AS km
    FROM public.incidents i
    WHERE i.status='active' AND i.verification_status='confirmed' AND i.location_verified
      AND i.canonical_incident_id IS NULL AND i.latitude BETWEEN lat-0.09 AND lat+0.09
  )
  SELECT c.disaster_domain, c.severity, CASE WHEN c.km<=2 THEN 2 WHEN c.km<=5 THEN 5 ELSE 10 END
  FROM candidates c WHERE c.km<=10 ORDER BY c.km, c.updated_at DESC, c.id LIMIT 30;
END$$;
REVOKE ALL ON FUNCTION public.nearby_citizen_reports(double precision,double precision) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.nearby_citizen_reports(double precision,double precision) TO authenticated;
COMMIT;
