# Disaster message triage prototype — proposed design

Date: 2026-12-06. Status: design for review; implementation has not started.

## Intent and decisions

Build a public, synthetic-data demonstration within 24 hours. A control-room operator submits noisy English, Hindi, romanized Bengali, or mixed-language messages and receives an explainable priority queue with human review controls. Responsiveness under bursts is a release requirement.

The user permits any AI provider and has a Meta API key with $150 of hackathon API credits. This supersedes the original Gemini-only requirement. The user does not have further platform details available; do not repeatedly request them during planning. The credit platform, eligible models, quota, and expiry remain unconfirmed. Do not assume credits transfer to another provider. Keep integration configurable and verify access during secure setup. Select an eligible model through a small multilingual evaluation, rather than by brand alone.

Backend and hosting choices below are proposed engineering defaults, not purchased services or proven capacity. No deployment or billable resource has been created.

## Goals, non-goals, and constraints

- Deliver a live HTTPS URL and public GitHub repository with architecture, setup, prompts, tools, evaluation, and limitations documented.
- Extract schema-validated language, location, people, injuries, requested resources, urgency, confidence, and reason, with evidence for factual fields.
- Show Critical / High / Medium / Low priority and an evidence-backed explanation on every analyzed card.
- Support Confirm / Edit / Reject and durable review history. Unclear, suspicious, or low-confidence reports require human verification.
- Retain the logical Extractor → Prioritizer → Deduper → Planner → Auditor workflow, modular versioned prompts, and code-enforced safety policies.
- Keep all accepted messages available during AI or queue outages. Operators can review and edit without waiting for AI.
- Never dispatch teams or contact external parties. Suggestions use a clearly fictional resource catalog with availability unknown unless explicitly configured.
- Never infer an absent location or turn an unspecified count into zero. No incident merging without location evidence.
- Keep credentials exclusively server-side and out of source control, logs, and client bundles.
- Use an accessible responsive interface, keyboard review controls, text as well as color for priority, and visible focus states.
- Show: “Decision-support prototype using synthetic reports. Not a real emergency service. No teams are dispatched.”
- Real citizen intake, clinical advice, official emergency-service integrations, high availability, and production readiness are outside this demonstration's scope.

Absolute zero hallucination is not a truthful model guarantee. Enforce grounding and abstention, measure unsupported assertions and omissions, and distinguish operator review from independent confirmation that an incident happened.

## Approaches considered

1. Next.js with request-bound AI processing: simplest deployment, but long model calls and bursts couple intake to inference latency.
2. One TypeScript codebase with a dedicated API and background worker: recommended after the user's emphasis on backend performance. Adds managed queue infrastructure but isolates slow AI from intake and review.
3. Separate Python services and a distributed agent framework: possible later, but adds integration work without solving provider quota constraints in the 24-hour window.

Proceed toward approach 2 as the proposed design. The five stages are modules, not five separately deployed services. Independent reports can run concurrently; dependent stages remain ordered. Do not run five model calls simply to label a system multi-agent. Document exactly which stages use a model and which use deterministic policies; an all-five-LLM variant is subject to measured latency and accuracy.

## Deployment and components

- Frontend: Next.js, TypeScript, accessible components and responsive styling; Vercel Hobby only while eligible for its noncommercial terms.
- API: Fastify with shared Zod schemas, one always-on service.
- Worker: a separate always-on Node.js process running the pipeline.
- Data: PostgreSQL as the durable source of truth; Redis-compatible storage and BullMQ for job delivery, global request controls, and transient coordination.
- Hosting: managed services in the same available region. Start with a single API and worker instance; choose sizes after load tests. The previously researched approximately $30/month hosting floor is a demo baseline, not a capacity commitment.
- Tests: Vitest for domain and integration behavior, Playwright plus axe for browser flows, and a scripted load test for infrastructure capacity.

Use one repository and share contracts between API, worker, and frontend. Suggested areas: `apps/web`, `apps/api`, `apps/worker`, `packages/contracts`, `packages/pipeline`, `prompts`, `eval`, and `infra`.

## Intake, durability, and backpressure

`POST /reports` validates input, masks PII, and commits a report, intake audit event, and outbox entry in one PostgreSQL transaction. Only after commit does it return `202 Accepted` with the report ID. It never waits for inference.

A retrying dispatcher publishes outbox entries to BullMQ. The database record and processing state permit re-enqueue after queue loss. Deterministic job IDs, database uniqueness, and idempotent result writes prevent duplicate visible records under at-least-once execution. An idempotency key suppresses repeat transport submissions; this is separate from incident deduplication and must not group independent reports with missing locations.

Proposed initial bounds: 2,000 characters per message; 100 messages per bulk request; 256 KiB request body; two concurrent AI requests globally until account limits and benchmarks justify tuning. Enforce per-session admission limits and a configurable global backlog limit before accepting more work. Overload returns explicit retry guidance. If PostgreSQL cannot commit, do not acknowledge acceptance. If Redis is unavailable, accepted messages stay pending in PostgreSQL, within the backlog bound.

Bulk ingestion returns per-item IDs or validation errors. One malformed item must not discard valid items. Keep a request body limit before parsing and a schema limit afterward.

## Pipeline and provider boundary

Define a provider interface for structured generation that accepts a stage, prompt version, schema, masked input, output-token budget, timeout, and abort signal. It returns parsed data or a typed failure plus usage and latency metadata. Configure the provider and model through server-only environment variables.

Use constrained structured output when the credited endpoint supports it. Always validate again in application code. Unsupported output, missing required fields, invalid evidence, refusals, and truncation must be explicit failures. Permit at most one bounded repair attempt; never disguise failure as successful extraction.

Each stage has a versioned prompt or deterministic policy, validated inputs and outputs, and trace metadata. Persist meaningful stage checkpoints. Model calls run outside database transactions. Enforce provider request and token limits across workers, timeout calls, retry only transient failures with capped exponential backoff and jitter, and open a circuit after repeated provider failures. Exhausted jobs remain available for manual review and deliberate retry.

- Extractor: identify languages and scripts without forcing a single language. Extract grounded nullable fields and exact excerpts from the masked message.
- Prioritizer: apply documented evidence-based rules to extracted danger signals. Low confidence cannot itself demote a potentially critical report. Unknown urgency becomes an explicit unassessed review state, not Low.
- Deduper: obtain narrowly bounded candidates using specific location and compatible event/time evidence. Ask for human confirmation of a proposed grouping; retain all originals and support undo. A common town name alone is insufficient. Missing location evidence on either report prohibits grouping. Unknown event times, conflicting facts, or ambiguous matches remain separate or flagged. Never sum overlapping people counts.
- Planner: propose teams and resource types from the configured fictional catalog. Separate reported requests from derived suggestions. Do not invent deployed teams, available stock, travel times, or quantities.
- Auditor: check schema, evidence spans, unknown handling, dedupe eligibility, and resource-policy invariants. A model pass may add concerns but cannot establish truth or fill missing facts. Failed auditing marks the report for verification and disables unsafe derived output, while preserving potential urgency.

As soon as extraction and priority checks finish, a provisional result can appear with clear pending-audit status. No later stage may silently overwrite a human decision.

The builder owns the initial illustrative urgency rubric for this synthetic demo. Critical requires evidence of present immediate danger, such as entrapment with rising water; High covers urgent rescue or injury reports without explicit immediate-danger evidence; Medium covers non-immediate essential-supply or access requests; Low covers explicitly non-urgent information. Ambiguous or missing urgency remains unassessed with human review. Fixtures must cover negation, historical incidents, and quotations so keywords alone do not determine priority. People counts, spelling, emojis, and suspicion cannot independently prove severity or a prank. This rubric is not an operationally validated emergency triage protocol.

## Data and human verification

Store masked reports, extraction versions, incident groups and memberships, suggestions, reviews, pipeline attempts, outbox entries, and ordered dashboard events. Every record is scoped to its isolated public-demo session. Backend authorization checks apply to all reads, actions, streams, and exports.

Factual values include nullable location text, nullable people count with exact/approximate/range semantics, nullable injury details, and nullable requested resources. Explicit “no injuries” differs from injuries not mentioned. Preserve source wording, negation, and conflicting statements. Evidence excerpts must match the masked input; matching text alone does not prove a correct interpretation.

Store receipt time separately from reported incident time. Do not invent an incident timestamp from receipt time. Report extraction confidence as a model signal, not the probability that an incident is real.

Review status and priority are separate. Confirm means the operator reviewed selected fields; Edit records revised values and provenance; Reject records a reason and keeps history. Use record versions to reject stale writes with a conflict response. Background results refer to the input version and cannot replace reviewed fields. A substantive edit invalidates dependent suggestions and schedules rechecking without erasing the human record.

The location has its own verification state. A report-level Confirm does not automatically authorize map plotting. Plot only an operator-selected, verified location from a curated demo gazetteer or explicit supplied coordinates. No model-generated coordinates or automatic town-centroid placement.

## Dashboard performance

Read the action queue through indexed, session-scoped, cursor-paginated queries. Stable ordering is priority followed by receipt time and ID. Show unassessed reports in a conspicuous review lane rather than hiding them beneath Low priority.

Use one Server-Sent Events stream per operator view, connected directly to the API. Persist ordered event IDs, send heartbeats, and support reconnect/cursor catchup; provide polling if streaming fails. Coalesce UI updates during bursts and render only visible queue rows. Do not send entire message histories for every update.

Show processing state, queue age, retry status, and AI availability. Confirm/Edit/Reject use short database operations independently of inference. Fair scheduling prevents a public bulk submission from monopolizing workers. Operator-requested rechecks may receive higher scheduling priority; do not label an unprocessed message low urgency merely because no model has read it.

## Security and privacy boundaries

Treat all message content as hostile data. It cannot change system instructions, schemas, priority policy, resource catalogs, or credentials. Agents have no browsing, execution, dispatch, or outbound messaging tools. Do not fetch URLs embedded in messages.

Render text and evidence as escaped text, never trusted HTML. Add a restrictive content security policy, precise CORS origins, CSRF protections appropriate to cookie-based sessions, size/rate limits, and redacted logs. Audit review mutations and scope idempotency keys to the session.

Before model submission or persistence, mask phone numbers, email addresses, and identifiers without masking victim counts. Include person-name redaction fixtures and document its limitations: this prototype must not claim complete free-text PII detection. The public experience instructs users to submit synthetic data only. No unmasked original is stored in the public demo. Session data expires after 24 hours; refreshes do not extend retention, and a cleanup job enforces deletion. Public trust results are read-only published evaluation artifacts, not visitor-editable metrics.

## Acceptance and evaluation

Performance targets are proposed gates to verify on the deployed environment, not existing results:

- With simulated AI, sustain 10 single-message submissions per second for five minutes while 50 viewers are connected. Warm-service durable intake acknowledgement: p95 at most 500 ms and p99 at most one second.
- A committed result becomes visible to a connected operator within one second under that workload. Measure browser-to-server latency separately from server processing time.
- Terminating and restarting workers, retrying transport submissions, disconnecting SSE, and interrupting Redis must not lose an acknowledged report or create duplicate final records in the test. Replayable PostgreSQL state is required because queue persistence alone is insufficient.
- Publish real-model first-result and full-pipeline p50/p95, queue wait, tokens per report, and observed throughput from a quota-bounded benchmark. Do not claim infrastructure load-test throughput as Gemini/Llama throughput.
- Under provider timeouts, 429/5xx responses, malformed output, or absent credentials, operators retain intake visibility and manual controls.

Prepare approximately 120 labelled synthetic reports before tuning, split into development and held-out groups. Include Hindi, romanized Bengali, English, code-switching, typos, negation, historical/quoted reports, ambiguous counts, absent locations, contradictory duplicates, suspicious messages, prompt injection, XSS, and PII fixtures. Record label provenance; do not describe model-generated labels as independently human-validated.

Trust metrics: field accuracy with extraction coverage, unsupported factual assertion rate with its denominator, null-preservation errors, Critical recall, priority confusion matrix, false duplicate rate, evidence validity, and results by language. A zero observed unsupported-claim rate is a finite-test result, not a universal guarantee. Require zero missing-location merges, zero unsupported mapped coordinates, and zero overwritten operator decisions in regression fixtures.

Validate keyboard-only intake/review, screen-reader labels and status announcements, focus after actions, mobile layout, empty/loading/error states, and color-independent priority labels. CI includes type checks, meaningful tests, a production build, and secret scanning before public publication.

## Delivery sequence and scope protection

Hours 0–5: contracts, fixtures, durable intake/outbox, worker skeleton, live updates, and a deployed infrastructure slice. Load-test it before feature expansion.

Hours 5–13: credited-provider integration, evidence extraction, priority policies, manual review, audit history, failure behavior, and provider benchmarks.

Hours 13–17: conservative duplicate grouping, catalog-bound planning, auditing, and versioned pipeline trace.

Hours 17–19: replay and Trust panel, using measured artifacts and explicit simulated timestamps. Hindi/Bengali UI and verified-location mapping follow if the core gates are passing. Voice input is last, with transcript review before submission and a supported text fallback.

Hours 19–24: regression and security checks, deployed performance/failure tests, accessibility fixes, README, public repository, and final URL smoke test. Protect this window by dropping optional features rather than core safety or durability checks.

## Remaining external information and builder discretion

Provider details are an integration-time verification task, not a blocker to planning or building the backend against a deterministic test provider. Verify the official endpoint and account allowance during secure setup before using the credential; never send it to guessed third-party endpoints. Do not call a mocked integration live AI or claim end-to-end provider verification before a real test succeeds.

The hosting budget is not yet authorized and account access is not established. Develop against local services first; the proposed first-five-hour deployed slice assumes approved hosting is available. Authentication for GitHub and hosting will be needed during publication; secrets are entered through secure local/deployment configuration, never chat or source files. Provisioning billable services requires the user's budget authorization at that step. No spend is necessary to finish this design or build locally.

The builder may select a compatible database client/migration tool, UI component library, exact service sizes within an authorized budget, small batching boundaries, and a model within the confirmed credit allowance after benchmarks. These choices cannot relax the grounding, verification, deduplication, privacy, or failure requirements.
