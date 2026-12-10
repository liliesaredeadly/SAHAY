-- The review RPC retains source form locations on missing extractions. When the
-- source statements disagree, clear that fallback on the machine assessment.
-- A human can still verify a place and both immutable sources remain readable.
CREATE FUNCTION public.clear_conflicting_assessment_location() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  NEW.reported_location := NULL;
  RETURN NEW;
END;
$$;
CREATE TRIGGER clear_conflicting_assessment_location
BEFORE UPDATE OF evidence ON public.incidents FOR EACH ROW
WHEN (NOT NEW.human_edited AND NOT NEW.location_verified AND 'conflicting_reported_location' = ANY(NEW.flags))
EXECUTE FUNCTION public.clear_conflicting_assessment_location();
REVOKE ALL ON FUNCTION public.clear_conflicting_assessment_location() FROM PUBLIC;
