# SAHAY

AI-powered disaster-response decision support, built with Next.js App Router, TypeScript, Tailwind/shadcn primitives, Supabase and server-side Meta and Gemini adapters. Text, images, video and voice become an explainable incident queue with independent humanitarian needs and human review.

**SAHAY is an AI-powered disaster-response decision-support prototype. It is not an emergency service and does not replace official emergency authorities or human decision-making.**

Use synthetic data for the public demo. `/demo` is explicitly simulated and works without credentials. Operational pages require a configured Supabase project and sign-in. `/setup` explains the missing setup. No live cloud integration is implied by a successful local build.

## Citizen and control-room dashboards

| Workspace | Synthetic demo | Signed-in route | Actions |
| --- | --- | --- | --- |
| Citizen | `/demo?view=citizen` | `/citizen` | Write a report, attach or record media, follow the review status of your own submissions |
| Control room | `/demo` | `/dashboard` | Review the priority feed, inspect sources, record decisions and track each need |

To try the handoff, open the citizen demo, choose **Write a report**, submit a fictional message and open **View my reports**. Select **Control room demo** to review it, then **Citizen dashboard** to see the outcome. Both views share the same tab’s temporary data until you reload. In the signed-in app, **Refresh status** retrieves the latest review result. A reviewed receipt records a human decision and does not promise dispatch.

For the Advanced MVP, see the [technical report, operating instructions and verification results](docs/ADVANCED-MVP.md).

## Local setup

1. Install Node.js 22.14 or later and run `npm ci`.
2. Copy `.env.example` to `.env.local`. Keep `.env.local` and `.env` ignored. The worker reads `.env.local` first, then `.env`; never paste a secret into chat or commit one.
3. Run `npm run dev`, then open `http://127.0.0.1:3000/demo`.
4. Configure Supabase as below. Run `npm run worker` in a second terminal for queued AI/media processing. Without the worker, reports remain queued; review and intake remain available.

## Environment

| Variable | Where | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Next.js + worker | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Next.js | Browser-safe project key; RLS still required |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Next.js | Optional legacy public-key alternative |
| `SUPABASE_SERVICE_ROLE_KEY` | Worker only | Private service key; never put in browser code |
| `MODEL_API_KEY` | Worker only | Private current Meta API credential |
| `AI_PROVIDER` | Worker | `meta` by default. Also accepts `gemini` and explicit legacy `llama` |
| `GEMINI_API_KEY` | Worker or evaluation CLI | Private Google-issued credential when `AI_PROVIDER=gemini` |
| `GEMINI_MODEL` | Worker or evaluation CLI | Gemini model enabled for the account and compatible with structured output |
| `META_MODEL` | Worker | Configurable documented model; example `muse-spark-1.3` |
| `META_API_BASE_URL` | Worker | Documented current base `https://api.meta.ai/v1` |
| `LLAMA_API_KEY`, `LLAMA_MODEL` | Worker | Optional explicit legacy API configuration |
| `AI_MAX_CALLS` | Worker | Shared database call budget, default 1000; not a dollar budget |
| `AI_RPM` | Worker | Actual model/ASR requests per worker, default 12/minute |
| `WORKER_CONCURRENCY` | Worker | Concurrent jobs, default 2, maximum 4 |
| `APP_ORIGIN` | Next.js | Exact deployed site origin; local `http://127.0.0.1:3000` |
| `NEXT_PUBLIC_SITE_URL` | Next.js | Auth callback site URL |

The current Meta adapter uses `POST /v1/chat/completions` with strict structured output; ASR uses the separately documented `POST /v1/asr/transcribe` with PCM WAV. Credentials and entitlement must match the selected endpoint/model. No live Meta request was made without a configured key. Legacy Llama credentials are not silently routed to a new host. See [official Meta documentation](https://dev.meta.ai/docs/overview).

## Supabase setup and migrations

1. Create a Supabase project. Set its URL and publishable key locally; place the service-role key only in the worker environment.
2. Apply every file in `supabase/migrations/` in filename order through the Supabase SQL editor, or run `supabase link --project-ref YOUR_PROJECT_REF` followed by `supabase db push` with the Supabase CLI. Review the migration first; use a fresh project for this prototype.
3. In Auth settings, enable email/password and email confirmation. Set the site URL and allow `http://127.0.0.1:3000/api/auth/callback`, your deployed `/api/auth/callback`, and reset-password redirect paths. Configure an email provider for reliable delivery. Use the registration/login flow, not hard-coded demo accounts.
4. Migration 004 makes `citizen` the default signup role. Existing profiles keep their assigned roles. On an upgraded project, review legacy field-viewer accounts and assign public reporters the citizen role before opening registration. Grant an initial operator/admin **as the project database administrator**, using the actual user's UUID: `update public.profiles set role = 'administrator' where id = 'USER_UUID';`. Never accept a role from signup metadata or allow self-promotion.
5. The migration creates private `incident-media-raw` and `incident-media-processed` buckets and their policies. Ensure bucket limits allow the documented file types and 25 MiB maximum; images are capped at 8 MiB by the application. Enable the Storage API. Raw objects are quarantined; only validated processed objects get playback URLs.
6. Enable Realtime for the incident, humanitarian-needs and report tables if the project configuration has disabled the migration's publication setup. Changes are still subject to RLS.
7. Start the worker. Verify a synthetic text report, an upload, a live update, a second user's access denial, a need resolution and an audit trail against the real project.

## Backend domains

The backend is organized by responsibility under [domains/](domains/). Reporting accepts source messages, intelligence assesses and translates them, media handles attachments, and review serves the queue and records operator decisions. See the [domain map and worker workflow](docs/ARCHITECTURE.md#backend-domains) for entry points and ownership.

## Features and workflow

The incident feed puts ranked reports and source text alongside their priority reasons. Select **Review report** to open the evidence and human review actions, or use **Focus view** to move through a filtered queue. **Add media** opens capture or upload. In the synthetic demo, attached files play locally for the current browser session. The labelled, AI-generated photographs and animated demo clip illustrate two sample reports. They are never used as evidence or shown on live reports.

`Extractor → Disaster Classifier → Humanitarian Needs Classifier → Prioritizer → Deduplicator → Resource Planner → Auditor`

Prompts and policies live in `domains/intelligence/`, with explicit versions and an honest model-versus-policy trace. The pipeline makes a bounded structured extraction request; deterministic evidence checks and policy stages avoid seven serial AI calls. Unknown fields remain null. Quotes support claims; ambiguous evidence stays marked for verification. Low confidence does not downgrade high danger.

Disaster, need domain and urgency are separate. Each need follows OPEN → ACKNOWLEDGED → IN_PROGRESS → RESOLUTION_PENDING → RESOLVED. Only an authorized human confirms resolution with notes; an incident stays active until all needs are resolved. Optimistic versions and job fencing protect newer reviews from stale work. Resources are suggestions only; there is no automatic dispatch.

Direct resumable uploads keep large media out of Vercel request bodies. The separate Node worker validates signatures, dimensions, durations and sizes; strips metadata; normalizes video; extracts up to four timestamped frames per clip; and processes audio separately. Visual observations never establish exact location or population and are not summed across frames. Voice is limited to 60 seconds and video to 30 seconds. Text is PII-masked before immutable persistence. This preserves source wording after masking, not an unredacted archive of private data. Media is **not** automatically face/voice redacted; use synthetic media only.

See [the workflow architecture](docs/ARCHITECTURE.md), [implementation plan](docs/superpowers/plans/2026-12-07-next-supabase.md), and version-controlled migrations for the complete structure. The older `apps/` implementation remains a tested reference and supplies reusable provider/media modules; root Next.js is the primary app.

## Reading reports across languages

Intake accepts Indian-language text in native scripts, Roman letters and mixed-language messages. The extractor can identify two- and three-letter language codes and optional script tags. Uncertain input goes to a human reviewer. Coverage and accuracy vary by language and dialect. The existing urgency rules cover English, Hindi and Bengali. Reports identified in other languages require a human urgency assessment.

Each source has **Read translations** in the review desk. The worker requests English, Hindi and a regional reading in the same call for a short report. Longer reports use bounded chunks. Captions and available transcripts are translated, with the original evidence kept alongside them. Each call shares the worker’s rate limit and budget. A missing or failed translation stays unavailable.

All 28 states and eight union territories have editable reading defaults. West Bengal defaults to Bengali, Maharashtra to Marathi and Tamil Nadu to Tamil. At intake, select a state or override the regional reading language. A bulk selection applies to the whole batch. Without a selection, a clearly reported state can supply the default. An unknown state leaves the third language open. If Hindi or English is the local choice, its existing reading carries the regional label. These defaults are product choices for a multilingual population. [Indian government overview of linguistic minorities](https://sansad.in/getFile/annex/269/AU132_H0oMbi.pdf?source=pqars)

Apply the migrations in order and run a worker with the selected AI provider for new live reports. Older reports have no generated translations until reprocessed. The synthetic demo includes handwritten examples in **Water rising near school** and **Blocked road**. Newly entered demo text stays local and makes no model calls.

## Testing

```sh
npm run typecheck
npm test
npm run build
npm run test:e2e # Chrome locally; CI installs Chromium
```

Tests exercise malformed provider responses, source grounding, prompt injection, unknowns, multilingual fixtures, private media, real synthetic FFmpeg processing, Postgres policies/lifecycle, stale workers and UI controls. Local S3 fixture and filesystem-link tests require normal loopback/filesystem permissions. PGlite tests verify SQL but do not certify hosted Supabase Auth, email, TUS or Realtime. The Trust panel shows **Not evaluated yet** until a labelled model evaluation has actually run. After configuring the key, `npm run evaluate` runs the selected provider against 20 synthetic cases in `eval/labelled-v3.json` and writes `eval/results.json`; redeploy to include the result. This explicit evaluation command is outside the database worker call budget. Development safeguard tests are not model accuracy metrics.

## Deployment

1. Publish the source to a GitHub repository after reviewing ignored files and running the checks above. Do not add `.env*`, `.data/`, media, database files or keys. This workspace does not automatically make a public repository.
2. Import the repository into Vercel with the Next.js preset. `vercel.json` supplies the build/install commands. Set the public Supabase variables and `APP_ORIGIN`/site URL. Do not add the service-role key to a public variable. Deploy, then update Supabase redirect allowlists to the exact URL.
3. Deploy the worker on a long-running Node/container host: `docker build -f Dockerfile.worker -t sahay-worker .`, then run it with private environment variables. It must have FFmpeg's installed platform binary, writable temporary space and outbound access to Supabase and the selected model provider. A Vercel request handler is not the media worker.
4. Configure project/host quotas and an API spending cap appropriate to the available credits. The call-count limit does not enforce a monetary cap. Start with one worker and concurrency 2. No paid resources have been provisioned by this project.
5. Run the real-project smoke checks above before sharing a live operational URL. A public demo should display synthetic data and the prototype disclaimer.

The operator can create a resource ledger at `/resources` and monitor actual jobs at `/system`. For a disposable local multi-connection PostgreSQL test, run `npm run test:concurrency` as described in the technical report. This exercises locks independently of PGlite.

## Remaining work

Cloud-dependent checks: Supabase project creation/secrets, real sign-in/recovery/email, Storage/TUS and Realtime, authenticated Meta/ASR entitlement, hosted worker operation, public GitHub publication and live deployment. The user chose to configure Supabase and the API key later; these have not been represented as verified. Publishing also needs the intended GitHub browser account and 2FA; no repository was created under the different account encountered during the publishing check.

Unfinished optional enhancements: full Hindi/Bengali interface translation, timed Simulate Night replay, and an independently validated evaluation dataset. Multilingual source processing and synthetic benchmark fixtures are implemented. Orphan-object reconciliation after ambiguous database/storage outages also remains: the worker preserves possibly referenced playback in that exceptional case.

## Tools used

Next.js, React, TypeScript, Tailwind CSS, shadcn-style Radix primitives, Supabase JS/SSR, Zod, Lucide, Leaflet/OpenStreetMap, tus-js-client, FFmpeg/FFprobe, Sharp, Vitest/Testing Library, PGlite and Playwright. Source changes were developed with Codex and parallel implementation/review agents. The map uses OpenStreetMap attribution; no paid map provider is required.
