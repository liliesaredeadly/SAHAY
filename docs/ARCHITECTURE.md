# SAHAY workflow and architecture

The current application uses Next.js App Router and Supabase. The previous Vite/Fastify implementation is retained under apps/ as a tested reference and source of reusable media/provider modules; it is not the primary deployment.

```mermaid
flowchart TD
  Citizen[Citizen dashboard] --> Device[Owner-scoped IndexedDB outbox]
  Device --> Intake[Next.js intake: text, images, video, voice]
  Operator[Authenticated operator] --> Intake
  Intake --> Guard[Origin, schema, role, rate and PII checks]
  Guard --> DB[(Supabase PostgreSQL + RLS)]
  Intake --> Upload[Direct resumable private upload]
  Upload --> Raw[(Private raw media bucket)]
  DB --> Jobs[Durable jobs: atomic claims, leases, fencing]
  Jobs --> Worker[Separate bounded Node worker]
  Jobs --> Monitor[Operator system status and failed jobs]
  Monitor -->|Audited retry| Jobs
  Raw --> Worker
  Worker --> Media[Signature checks + FFmpeg / Sharp]
  Media --> Frames[Timestamped frames + separate PCM audio]
  Frames --> ASR[Documented Meta transcription adapter]
  Media --> Processed[(Private processed media bucket)]
  ASR --> Extract[Meta or Gemini structured extractor]
  Frames --> Extract
  Extract --> Disaster[Disaster classifier]
  Disaster --> Needs[Humanitarian needs classifier]
  Needs --> Priority[Per-need urgency + overall severity]
  Priority --> Dedupe[Conservative duplicate candidates]
  Dedupe --> Plan[Resource suggestions]
  Plan --> Audit[Grounding auditor]
  Audit --> DB
  Audit --> Readings[Worker translates masked text and available transcripts]
  Readings --> DB
  DB --> Realtime[Supabase Realtime]
  Realtime --> Queue[Stable priority feed + arrival buffer]
  Operator --> Queue
  DB --> Receipts[Sender-scoped report receipts]
  Receipts --> Citizen
  Queue --> Review[Human Confirm / Edit / Reject / Verify]
  Review -->|Human approval| Stock[Versioned capacity reservation]
  Stock --> NeedState
  Review --> NeedState[Independent need lifecycles]
  NeedState --> History[All needs resolved: archive / reopen]
  Review --> Map[Human-verified coordinates only]
```

## Backend domains

| Domain | Owns | Main entry points |
| --- | --- | --- |
| [Reporting](../domains/reporting/) | Original messages, single and bulk intake, retry identity, state-language preferences and access to stored readings | `intake.ts`, `requests.ts`, `regions.ts` |
| [Intelligence](../domains/intelligence/) | Versioned prompts, extraction, ranking, duplicate candidates, suggested resources, translations and evaluation | `pipeline.ts`, `prompts.ts`, `translate.ts`, `assessment.ts` |
| [Media](../domains/media/) | Upload registration, resumable transfers, validation, normalization, transcription and signed playback | `uploads.ts` in the browser, `assets.ts` in the web server, `processing.ts` and `transcribe.ts` in the worker |
| [Review](../domains/review/) | Ranked queue, audit history, human verification, linking duplicates and need status transitions | `incidents.ts`, `queue.ts`, `actions.ts` |

A request to `POST /api/reports` passes through origin, session and input checks before Reporting stores the masked source and queues a job in one database transaction. The worker claims that job, calls Media for attachments and Intelligence for its assessment, then commits the result against the claim version. Review reads the queue and applies version-checked operator actions. Location verification and duplicate links require the database checks to succeed.

The public HTTP adapters are in `app/api/` and shared authentication and Supabase clients are in `lib/`. `services/worker.ts` starts the worker and `services/process-job.ts` coordinates its calls across domains. Database transactions, row policies and audit triggers are in `supabase/migrations/`. The four folders run inside the existing web and worker processes.

## Independent dimensions

Translation is a separate reading aid. Its versioned prompt and validation live in `domains/intelligence/translate.ts`. Source routing in `domains/reporting/regions.ts` uses the explicit regional preference or an unambiguous reported state. A separate call to the selected provider generates all distinct target languages for each chunk. The worker checks output keys, preserved numeric literals and privacy masks, and obvious script mismatches. The fenced assessment transaction stores the readings with the individual original report. The operator opens them on demand through a report-scoped, RLS-protected endpoint. Translations never feed the priority or deduplication policies.

Disaster describes what happened. Need domains describe what assistance is requested. Each need has U0 immediate danger, U1 critical, U2 urgent, U3 moderate or U4 low; incident severity is separately S0 extreme through S4 low. Missing information remains null. Confidence expresses uncertainty and never silently reduces danger priority.

```mermaid
stateDiagram-v2
  [*] --> OPEN
  OPEN --> ACKNOWLEDGED: authorized human
  ACKNOWLEDGED --> IN_PROGRESS: authorized human
  IN_PROGRESS --> RESOLUTION_PENDING: field update
  RESOLUTION_PENDING --> RESOLVED: operator confirmation + notes
  RESOLVED --> OPEN: authorized reopen + notes
```

An incident remains active while any need is unresolved. Resolution records identify the authenticated human and preserve notes/time. Duplicate linking requires source location evidence and does not add counts or increase severity. Exact source text and reported location are retained separately in the private, immutable evidence layer. Operational records and model inputs use PII-masked copies. Exact-source reads require ownership/role checks and create audit entries; masking is not a guarantee of complete de-identification.

## Runtime boundaries

Next.js serves auth, protected pages and validated API routes. It enqueues durable database work and never waits for FFmpeg or a full AI pipeline in an intake request. Browser uploads use authenticated Storage access with RLS; no service key is exposed. A standalone worker owns media processing and paid AI calls. Its claim generation prevents an expired worker from overwriting newer work or human edits. Processed media is served through short-lived signed URLs only after row access checks.

Supabase Auth verifies identities; profiles store server-controlled roles. New accounts receive the citizen role. The citizen workspace (`/citizen`) submits through the reporting domain and reads the sender’s masked excerpts, attachment counts and review statuses through `my_report_receipts`. Its provider skips operational feed polling and Realtime subscriptions. The database binds receipts to the authenticated sender. Operators and administrators review the control room (`/dashboard`). Assigned field viewers can read permitted confirmed incidents and their own submissions. Mutations use transactional RPCs, optimistic versions and append-only audit records. Private raw media is quarantined until validation.

## Prompt structure

`domains/intelligence/prompts.ts` contains versioned stage definitions. One bounded structured model request supplies candidates; explicit policy stages validate quoted source evidence, classify and rank, propose duplicates/resources, and audit claims. Trace entries distinguish model work from policy work. This avoids seven serial model calls on the critical path. The worker selects Meta, Gemini or legacy Llama using server-only configuration. Gemini handles text and normalized image frames. Speech transcription uses the Meta adapter. No endpoint probing with private keys.

Text and transcribed assertions need exact source quotes. Visual observations remain observations with timestamps, never visual geolocation or exact population/injury claims. Rendered strings use React text nodes; arbitrary HTML is not accepted. Pattern-based PII masking and grounding checks are safeguards, not a mathematical proof of zero hallucinations. Ambiguous and failed analyses remain visible for human review.

## Processing and coordination

The worker emits a pulse every 30 seconds. After three crashed lease generations or three unsuccessful transient attempts, the durable job moves to the failed queue. PostgreSQL records job transitions and serves aggregate metrics to authenticated operators. A retry is checked against the observed claim generation. The web health endpoint reports process liveness independently of database or worker availability.

Incident detail derives Received, Processing, Needs Verification, Verified, Assigned, In Progress, Resolved and Rejected from durable source processing, review, response stage and independent need status. Operators record inventory, check capability and available capacity, then approve a planning reservation. Stock rows are locked during approval, and closure or reassessment releases affected reservations. The production ledger starts empty.

## Verification and deployment

Vitest covers grounding, provider formats, malformed inputs, role boundaries, lifecycle invariants, media normalization, leases and UI actions. PGlite executes PostgreSQL migrations and role policies locally; it does not emulate real Supabase email delivery, Storage/TUS or Realtime. Those integrations need the later Supabase project configuration. Trust metrics stay Not evaluated yet until a model run against labelled fixtures is recorded.

Deploy Next.js on Vercel and the worker as a separate long-running Node/Docker service. Supabase hosts Auth/Postgres/Storage/Realtime. See README.md for exact setup and outstanding live checks. No teams are automatically dispatched.
