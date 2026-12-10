BEGIN;

ALTER TABLE public.profiles DROP CONSTRAINT profiles_role_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('citizen','field_viewer','operator','administrator'));
ALTER TABLE public.profiles ALTER COLUMN role SET DEFAULT 'citizen';
ALTER TABLE public.profiles ALTER COLUMN display_name SET DEFAULT 'Citizen';

CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  INSERT INTO public.profiles(id,display_name,role)
  VALUES (NEW.id,coalesce(nullif(left(NEW.raw_user_meta_data->>'display_name',80),''),'Citizen'),'citizen');
  RETURN NEW;
END$$;

CREATE OR REPLACE FUNCTION public.admin_set_role(p_user_id uuid,p_role text,p_notes text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND role='administrator')
    OR p_user_id=auth.uid() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF nullif(trim(p_notes),'') IS NULL THEN RAISE EXCEPTION 'NOTES_REQUIRED'; END IF;
  IF p_role NOT IN ('citizen','field_viewer','operator','administrator') THEN RAISE EXCEPTION 'INVALID_ROLE'; END IF;
  UPDATE public.profiles SET role=p_role WHERE id=p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  PERFORM public.log_incident_event(NULL,'role_changed',p_notes,jsonb_build_object('user_id',p_user_id,'role',p_role));
  RETURN jsonb_build_object('id',p_user_id,'role',p_role);
END$$;

CREATE OR REPLACE FUNCTION public.can_read_incident(p_incident_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.incidents i JOIN public.profiles p ON p.id=auth.uid()
    WHERE i.id=p_incident_id AND (p.role IN ('administrator','operator')
      OR (p.role='field_viewer' AND (i.created_by=p.id OR i.verification_status='confirmed')))
  )
$$;

ALTER POLICY suggestion_read ON public.resource_suggestions USING (public.is_operator());
CREATE INDEX reports_by_sender ON public.original_reports(created_by,created_at DESC,id DESC);

-- Expose only the sender's source and its public-facing status, even after duplicate linking.
CREATE FUNCTION public.my_report_receipts(p_page integer DEFAULT 0)
RETURNS TABLE(id uuid, submitted_at timestamptz, message text, place text, attachment_count integer,
  review_status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT r.id,r.created_at,left(r.original_text,280),r.reported_location,
    (SELECT count(*)::integer FROM public.media_assets m WHERE m.report_id=r.id AND m.status<>'rejected'),
    CASE WHEN i.status='resolved' THEN 'resolved' WHEN i.verification_status='rejected' THEN 'rejected'
      WHEN i.verification_status='confirmed' THEN 'reviewed' ELSE 'received' END
  FROM public.original_reports r JOIN public.incidents i ON i.id=r.incident_id
  WHERE r.created_by=auth.uid()
  ORDER BY r.created_at DESC,r.id DESC LIMIT 21 OFFSET greatest(0,p_page)::bigint * 20
$$;
REVOKE ALL ON FUNCTION public.my_report_receipts(integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.my_report_receipts(integer) TO authenticated;
COMMIT;
