BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

ALTER POLICY profile_read ON public.profiles
  USING (id = (SELECT auth.uid()) OR (SELECT public.is_operator()));
ALTER POLICY own_weather_area ON public.weather_areas
  USING (owner_id = (SELECT auth.uid()));

CREATE INDEX ai_assessments_job_id_idx ON public.ai_assessments (job_id);
CREATE INDEX ai_assessments_report_id_idx ON public.ai_assessments (report_id);
CREATE INDEX duplicate_links_actor_id_idx ON public.duplicate_links (actor_id);
CREATE INDEX duplicate_links_canonical_id_idx ON public.duplicate_links (canonical_id);
CREATE INDEX extracted_evidence_assessment_id_idx ON public.extracted_evidence (assessment_id);
CREATE INDEX extracted_evidence_incident_id_idx ON public.extracted_evidence (incident_id);
CREATE INDEX incident_audit_logs_actor_id_idx ON public.incident_audit_logs (actor_id);
CREATE INDEX incidents_canonical_incident_id_idx ON public.incidents (canonical_incident_id);
CREATE INDEX incidents_created_by_idx ON public.incidents (created_by);
CREATE INDEX media_assets_created_by_idx ON public.media_assets (created_by);
CREATE INDEX resolution_records_actor_id_idx ON public.resolution_records (actor_id);
CREATE INDEX resolution_records_incident_id_idx ON public.resolution_records (incident_id);
CREATE INDEX resolution_records_need_id_idx ON public.resolution_records (need_id);
CREATE INDEX resource_suggestions_incident_id_idx ON public.resource_suggestions (incident_id);
CREATE INDEX response_reservations_approved_by_idx ON public.response_reservations (approved_by);
CREATE INDEX response_reservations_resource_id_idx ON public.response_reservations (resource_id);
CREATE INDEX response_resources_checked_by_idx ON public.response_resources (checked_by);
CREATE INDEX review_priority_samples_audit_id_idx ON public.review_priority_samples (audit_id);
CREATE INDEX verification_records_actor_id_idx ON public.verification_records (actor_id);
CREATE INDEX verification_records_incident_id_idx ON public.verification_records (incident_id);

COMMIT;
