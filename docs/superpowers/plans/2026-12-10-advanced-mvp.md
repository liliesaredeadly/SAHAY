# SAHAY Advanced MVP implementation plan

Extend the existing Next.js reporting, intelligence, media and review domains. Keep Supabase as the durable source of truth and preserve the existing Meta adapter. The attached Advanced MVP brief adds Gemini, offline admission, capacity-aware planning, incident coordination and operational monitoring.

## Scope and checks

- [x] **AI reliability and measurement.** Extend `domains/intelligence`, the worker provider selection and the evaluation CLI. Ground supported fields in the masked source, expose contradictions, confidence and escalation, and validate provider results before storing them. Exercise multilingual, contradictory, irrelevant and incomplete messages, invalid output and provider downtime. Distinguish measured fixture performance from operational telemetry.
- [x] **Durable processing and observability.** Extend the existing one-job-per-report SQL queue. Cap repeated crashed leases, record state changes, expose the failed-job queue and support an audited, version-checked retry. Add a service-only worker heartbeat, structured logs, safe error tracking and an operator-only system status page. Test stale attempts, retry races, empty metric windows and database outages.
- [x] **Database integrity and lifecycle.** Extend the existing versioned human review and independent needs records using an additive migration. Track intake, processing, verification, assignment, progress and closure. Reserve real capacity transactionally only on explicit operator approval. Test competing updates, release on closure, rejection without assignment and row access across roles.
- [x] **Offline resilience.** Add an account-scoped IndexedDB outbox to citizen intake. Preserve masked text, attachments and stable replay identities through network interruptions. Distinguish local save, server receipt, attachment transfer and subsequent AI processing. Test interrupted sync, account changes and replay after an acknowledgement is lost.
- [x] **Integration and delivery.** Review the migration sequence, API and database permissions, forms, logs and secret boundaries. Run TypeScript, Vitest, production compilation and desktop/mobile browser tests. Document setup, deployment order, measured results and hosted checks that require credentials.

## Existing foundations

The intake RPC already commits the immutable masked source, incident and job in one transaction. The worker uses leased PostgreSQL claims, generation fencing, bounded service retries and a global AI call budget. Existing review RPCs use versions, source-grounded duplicate checks, append-only audit records and independent need resolution. Extend these paths in place so older records and clients retain their semantics.

## Integration boundaries

The lifecycle migration follows migration 004. Queue telemetry follows lifecycle. Offline media registration follows queue telemetry. These migrations must apply to an existing database as well as a fresh project. The web runtime uses the signed-in user's Supabase client. Only the worker receives service credentials. The public demo stays synthetic and makes no paid AI calls.
