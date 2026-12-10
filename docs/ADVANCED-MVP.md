# SAHAY Advanced MVP technical report

SAHAY accepts a citizen’s account of an incident, preserves the masked source, and gives operators an evidence-backed assessment to review. Public demos use synthetic data. Live accounts, inventory, processing history and measurements come from the configured project.

## What changed

| Area | Implemented behaviour | Where to use it |
| --- | --- | --- |
| Extraction and prioritization | Strict structured outputs, per-field evidence and confidence for location, affected people and injuries, explicit conflicts and missing facts, escalation cues, versioned prompts and recorded model identity. The most urgent unresolved need or incident severity drives the queue. | Incident feed and review detail |
| Duplicate review | Evidence checks consider the source location, time window and incident category. Operators compare the sources before linking. An unknown place cannot support a merge. | Duplicate candidates in incident review |
| Citizen delivery | A submitted report, its stable ID and its attachments commit together to an account-scoped IndexedDB outbox. Sync records each server acknowledgement. An interrupted attempt can resume in the same account. | Signed-in citizen dashboard and intake |
| Durable processing | PostgreSQL enqueues one job per report. Workers can run separately from the web app. Leases, generation checks and bounded retries protect against crashes, duplicated work and stale writes. Failures retain the original report and remain available to reviewers. | Worker and system status |
| Human coordination | Received, Processing, Needs Verification, Verified, Assigned, In Progress, Resolved and Rejected are visible in incident review. Operators can escalate, edit, reject, reopen and record resolution notes. Each need retains its own status. | Signed-in control room |
| Availability | Teams, equipment and supplies have a recorded capability, base, capacity, unit and update time. The plan shows compatible inventory. Explicit operator approval reserves capacity in a transaction. Resolution, release and reassessment return affected holds to availability. | Resource inventory and incident review |
| Monitoring | Active worker pulses, database observation time, queue counts, AI call reservations, failures, recent job events, retry recovery, model extraction latency and admission-to-completion latency. Empty measurement windows display as unmeasured. | Operator-only **System status** |
| Access and privacy | Supabase policies and server role checks protect sources, inventory, assignments, audit and monitoring. Report owners can see their receipts. API body limits apply while reading a stream. Server failures receive a reference ID and structured logs omit source text and credentials. | Database, API and worker |

## Run and deploy

1. Install Node.js 22.14 or later. Run `npm ci`, copy `.env.example` to a private local environment file, then run `npm run dev`. Use `/demo` and `/demo?view=citizen` to explore either dashboard without credentials.
2. For an existing installation, back up the Supabase project and rehearse the upgrade on a staging copy. Apply unapplied SQL files in `supabase/migrations` in filename order. Migration 005 adds planning capacity and lifecycle controls, 006 adds queue monitoring and crash limits, 007 adds replayable media registration, and 008 preserves location uncertainty on conflicting machine evidence. A fresh installation needs migrations 001 through 008. Existing accounts retain their roles.
3. Configure Supabase email authentication, the callback allowlist, private Storage buckets and Realtime as described in the [setup guide](../README.md#supabase-setup-and-migrations). Use separate citizen and operator accounts for the hosted smoke test.
4. Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `APP_ORIGIN` and `NEXT_PUBLIC_SITE_URL` in the web environment. Deploy the Next.js application with the supplied Vercel configuration or run `npm run build` and `npm start` on a Node host. Use HTTPS for deployed camera, microphone and offline features.
5. Deploy the worker separately using `Dockerfile.worker` or `npm run worker` on a long-running Node host. Supply `NEXT_PUBLIC_SUPABASE_URL` and private `SUPABASE_SERVICE_ROLE_KEY` there. Meta uses `AI_PROVIDER=meta`, `MODEL_API_KEY` and `META_MODEL`. Gemini uses `AI_PROVIDER=gemini`, `GEMINI_API_KEY` and `GEMINI_MODEL`. Choose a model enabled for the credential. Only the worker and explicit evaluation command need model secrets. The Gemini path uses Google’s structured generation API. [Gemini structured output](https://ai.google.dev/gemini-api/docs/structured-output)
6. Set the worker concurrency, request-rate and shared AI call limits to match the provider entitlement. Record actual capacity in `/resources`. In `/system`, verify that a fresh worker pulse is visible. Submit a synthetic report, interrupt and resume an attachment, approve one reservation, and verify that resolving the need releases it.

## How measurements work

- **Benchmark.** `npm run evaluate` uses the explicitly selected provider on 20 synthetic development cases in `eval/labelled-v3.json`. It records extraction agreement, need and urgency agreement, queue priority agreement, duplicate precision and recall, unsupported claims, false escalations, critical misses and latency. The Trust panel shows dataset provenance and sample denominators. The evaluation command makes paid calls outside the worker’s call budget.
- **Operations.** System status computes a 24-hour window from committed database events. Automatic retry recovery divides completed multi-attempt runs by all terminal multi-attempt runs. A job can complete with a manual-review fallback. Completion alone does not measure AI correctness. The call counter counts reserved attempts across all time. It cannot report a provider invoice.
- **Human review.** The first operator-confirmed priority for an individual recorded model assessment supplies an operational comparison. System status shows agreement, false critical escalations and missed critical reports with their denominators. Grouped incidents, unavailable model runs and unknown human tiers do not enter this sample. Operators can see the suggestion, so agreement is observational.
- **Logs.** The worker emits structured start, claim, connectivity and persistence events. A server-side failure response includes a reference that can be matched to the hosting logs. Durable job events include an identifier, generation and timestamp. Citizen messages and attachment content stay out of those event records.

## Reproducing verification

| Command | Coverage |
| --- | --- |
| `npm run typecheck` | Generated Next route types and strict TypeScript |
| `npm test` | Provider contract tests, multilingual safeguards, review and receipt access, media, migrations, leases, recovery and UI components |
| `npm run build` | Production application compilation and static generation |
| `npm run test:e2e` | Desktop and mobile browser workflows, including actual IndexedDB persistence and reconnection using a local test transport |
| `npm run test:concurrency` | Two real PostgreSQL connections racing for the same incident version and resource unit, plus parallel worker claims |

The concurrency command requires a fresh disposable local PostgreSQL cluster, an empty database named `sahay_concurrency_test`, and a local superuser connection in `SAHAY_TEST_DATABASE_URL`. It installs test-only Auth and Storage schemas, applies the real migrations and observes blocking locks before committing the winner. CI provisions a disposable PostgreSQL 17 service for this check. The application does not depend on this fixture.

## Results on 10 December 2026

| Local check | Observed result |
| --- | --- |
| TypeScript and Next.js production build | Both passed. The build generated all 20 static pages and compiled the dynamic application routes. |
| Vitest | 384 tests passed across 43 files, including provider failures, role boundaries, database transitions and queue recovery. |
| Browser workflows | 28 checks passed across desktop Chrome and an emulated Pixel 7. The offline scenarios used actual IndexedDB with a local test transport and covered reload, two tabs, account changes, quota exhaustion and lost acknowledgements. |
| Native PostgreSQL 19 | All eight migrations applied to a fresh local database. All three multi-session tests passed. A stale incident review could not overwrite the winner, two requests for the final resource unit produced one reservation, and a second worker skipped a locked claim. |
| Client bundles | A scan of the production static JavaScript found zero references to the configured server-side Meta, Gemini and Supabase service-role key names. |

The provider contract tests used controlled responses. Live model accuracy, hallucination rate and operational throughput remain unmeasured. The labelled evaluation requires a configured model, and the human agreement panel needs actual confirmed reviews.

## Operational limits

- The public demo keeps its reports in the browser session. Private receipts, offline synchronization, durable jobs and resource reservations use the signed-in routes. Offline persistence starts after the initial signed-in page visit. Background processing continues after server admission even when the sender closes the tab. Locally pending delivery resumes when the account returns online in the app.
- Device storage is subject to browser quota, eviction and local device access. Text masking is pattern-based. Attachment contents can identify people. The demo scope remains synthetic.
- Inventory is the latest quantity entered by staff. An approved reservation holds planning capacity. Physical dispatch and field delivery still require human coordination outside SAHAY.
- Model outputs require human review. Hosted Supabase Auth, Storage/TUS, Realtime, provider entitlement, language quality, public hosting, GitHub publication and performance under a sustained disaster-scale load require deployment validation. The project has no independently adjudicated operational benchmark.
