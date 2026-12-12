# SAHAY Advanced MVP technical report

SAHAY accepts a citizen’s account of an incident, preserves the masked source, and gives operators an evidence-backed assessment to review. Public demos use synthetic data. Live accounts, inventory, processing history and measurements come from the configured project.

Open the hosted [control-room demo](https://sahay-web-production.up.railway.app/demo), [citizen demo](https://sahay-web-production.up.railway.app/demo?view=citizen), or [sign-in page](https://sahay-web-production.up.railway.app/login). The [11 December deployment record](DEPLOYMENT.md) documents the online website, Singapore worker and Supabase migrations through 013. The hosted authenticated report/small-image/AI/review/receipt/responder rehearsal passed. Prepared public-demo assessments and readings are simulated; new demo reports do not call a model. Live public email signup and password recovery passed; Brevo IP blocking stays enabled with only the approved Supabase sending IP authorized.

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
2. For an existing installation, back up the Supabase project and rehearse the upgrade on a staging copy. Apply only unapplied SQL files in `supabase/migrations` in filename order. A fresh installation needs all **13 migrations, 001–013**. Migrations 005–008 add planning/lifecycle controls, queue monitoring, replayable media registration and assessment conflict handling. Migrations 009–013 add staff requests/nearby reports, reporter locations, fallback delivery, area alerts and manually confirmed responding-team positions. Existing accounts retain their roles. The configured hosted project already has migration 013; do not replay it.
3. Configure Supabase email authentication, the callback allowlist, private Storage buckets and Realtime as described in the [setup guide](../README.md#supabase-setup-and-migrations). Use separate citizen and operator accounts for the hosted smoke test.
4. Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `APP_ORIGIN` and `NEXT_PUBLIC_SITE_URL` in the web environment. The current hosted application uses the [Railway Docker setup](DEPLOYMENT.md); the supplied Vercel configuration or `npm run build` and `npm start` on a Node host are alternatives for the web service. Use HTTPS for deployed camera, microphone and offline features.
5. Deploy the worker separately using `Dockerfile.worker` or `npm run worker` on a long-running Node host. Supply `NEXT_PUBLIC_SUPABASE_URL` and private `SUPABASE_SERVICE_ROLE_KEY` there. Meta uses `AI_PROVIDER=meta`, `MODEL_API_KEY` and `META_MODEL`. Gemini uses `AI_PROVIDER=gemini`, `GEMINI_API_KEY` and `GEMINI_MODEL`. Choose a model enabled for the credential. Only the worker and explicit evaluation command need model secrets. The Gemini path uses Google’s structured generation API. [Gemini structured output](https://ai.google.dev/gemini-api/docs/structured-output)
6. Set the worker concurrency, request-rate and shared AI call limits to match the provider entitlement. The approved trial setup uses concurrency 1 and a cumulative ceiling of 25 calls. After diagnosis and the successful hosted rehearsal, 18 reservations are used and 7 remain; the ceiling is not a currency cap. Record actual resource capacity in `/resources` and verify a fresh worker pulse in `/system`. Browser resumable upload, inventory/reservations and larger workloads require their own rehearsal beyond the completed small-image/report flow.

## How measurements work

- **Benchmark.** `npm run evaluate` inspects the synthetic development dataset offline; it makes no model calls and does not measure accuracy. Explicit `npm run evaluate -- --live` requires enough remaining shared reservations for all 20 cases and meters each attempted provider call through the approved cumulative `AI_MAX_CALLS` ceiling and RPM gate. Missing, zero, invalid or above-25 limits disable paid work. The last observed seven remaining reservations cannot cover this dataset. Only a completed live run records extraction/needs/urgency/priority agreement, duplicate precision/recall, unsupported claims and latency; the Trust panel retains provenance and denominators. These development cases remain independently unvalidated.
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

## Historical results on 10 December 2026

These are dated checkpoints, not a claim that the latest source passes every check. See the [verification record](VERIFICATION.md) for the current status.

| Local check | Observed result |
| --- | --- |
| TypeScript and Next.js production build | Both passed. The build generated all 20 static pages and compiled the dynamic application routes. |
| Vitest | An earlier run passed 384 tests across 43 files, including provider failures, role boundaries, database transitions and queue recovery. Later additions are outside that count. |
| Browser workflows | An earlier subset passed 28 checks across desktop Chrome and an emulated Pixel 7. A later run initially passed 67/68; one check failed during an environment/network suspension, then its isolated unchanged repeat passed 3/3. Offline scenarios used actual IndexedDB with a local test transport, not hosted delivery. |
| Native PostgreSQL 19 | The eight migration files present at that checkpoint applied to a fresh local database. All three multi-session tests passed: competing reviews preserved the winner, only one reservation obtained the final resource unit, and a second worker skipped a locked claim. Later migrations are outside this historical result; see the current [verification record](VERIFICATION.md). |
| Client bundles | A scan of the production static JavaScript found zero references to the configured server-side Meta, Gemini and Supabase service-role key names. |

The provider contract tests used controlled responses. Live model accuracy, hallucination rate and operational throughput remain unmeasured. The labelled evaluation requires a configured model, and the human agreement panel needs actual confirmed reviews.

## Historical release checkpoint on 11 December 2026

An earlier checkpoint passed **509 unit/database tests across 61 files**, **68 desktop/mobile browser checks**, and the production build including TypeScript. The unchanged storage fixture tests passed with the required junction/loopback permissions. Duplicate comparison, canonical-state fencing and safe failure logging are covered. The completed hosted rehearsal verified password/cookie access, private image upload/playback, actual Meta extraction and three language readings, three needs, independent resolution, staff review, owner receipt, private audit and responding-team share/update/stop. Temporary users and exact media were cleaned up. Moving the single worker to Singapore resolved its tested generation HTTP 404. These checks establish the tested workflow, not model accuracy or large-scale capacity. Live email confirmation and password recovery passed, including public-origin callbacks and replacement-password login. Consult the [verification record](VERIFICATION.md) for later source checks and the [deployment record](DEPLOYMENT.md) for hosted status.

## Operational limits

- The public demo keeps its reports in the browser session. Private receipts, offline synchronization, durable jobs and resource reservations use the signed-in routes. Offline persistence starts after an initial signed-in online page visit. Background processing continues after server admission even when the sender closes the tab. Locally pending delivery resumes when the account returns online in the same browser.
- Device storage is subject to browser quota, eviction and local device access. Text masking is pattern-based. Attachment contents can identify people. The demo scope remains synthetic.
- Inventory is the latest quantity entered by staff. An approved reservation holds planning capacity. Physical dispatch and field delivery still require human coordination outside SAHAY.
- Model outputs require human review. The hosted small-image/report flow and separate Auth email/recovery rehearsal passed. Browser TUS/Realtime, push, unexercised provider paths, language quality and sustained-load capacity still require validation. Larger hosted media memory use is unmeasured. The project has no independently adjudicated operational benchmark.
- Private victim and assigned-responder GPS sharing requires explicit consent and an open page, with Stop and a 15-minute expiry. Browser checks use fictional positions; native background tracking and dispatch are not claimed. Manual control-room positions remain a fallback with a 30-minute expiry. See [tracking instructions](LIVE-TRACKING.md). WhatsApp export import and locality/need grouping are proposed only; the app has no personal WhatsApp inbox connection.
- GitHub publication and a submission recording remain pending. No Git remote or repository/video URL is recorded in this checkout.
