# SAHAY

AI-powered disaster-response decision support, built with Next.js App Router, TypeScript, Tailwind/shadcn primitives, Supabase and server-side Meta and Gemini adapters. Text, images, video and voice become an explainable incident queue with independent humanitarian needs and human review.

**SAHAY is an AI-powered disaster-response decision-support prototype. It is not an emergency service and does not replace official emergency authorities or human decision-making.**

Use synthetic data for the public demo. `/demo` is explicitly simulated and works without credentials. Operational pages require a configured Supabase project and sign-in. `/setup` explains the missing setup. No live cloud integration is implied by a successful local build.

The real application is deployed for a **limited public beta** at [sahay-livid-nine.vercel.app](https://sahay-livid-nine.vercel.app). The latest deployment and verification are recorded in the [Vercel release record](docs/VERCEL-RELEASE-2026-12-12.md), alongside the broader [12 December readiness report](docs/PRODUCTION-READINESS-2026-12-12.md). Approved SQL units 01–03 are applied; optional indexes remain deferred. The source repository is public at [liliesaredeadly/SAHAY](https://github.com/liliesaredeadly/SAHAY). Use the [documented npm test commands](docs/TESTING.md) for bounded owned-browser cleanup.

Use [real sign-up](https://sahay-livid-nine.vercel.app/register) or [sign in](https://sahay-livid-nine.vercel.app/login) for a Supabase-backed workspace. The separate [control-room demo](https://sahay-livid-nine.vercel.app/demo) and [citizen demo](https://sahay-livid-nine.vercel.app/demo?view=citizen) use prepared fixtures; newly entered demo reports remain unassessed and make no model calls. For a synthetic walkthrough, open **Water rising near school**, inspect its original and translations, then resolve one need and check that the other stays open.

As observed on **11 December 2026**, the Railway website and Singapore worker were online and Supabase was configured through migration 013. A hosted synthetic rehearsal passed password/cookie authentication, image processing and private playback, AI assessment and English/Hindi/Bengali readings, independent need resolution, owner receipts, audit and responding-team location updates. Temporary accounts and exact test objects were cleaned up. Live public email signup and password recovery passed; Brevo IP blocking stays enabled with only the approved Supabase sending IP authorized. See the dated [deployment record](docs/DEPLOYMENT.md), [verification record](docs/VERIFICATION.md) and [12 December Vercel release](docs/VERCEL-RELEASE-2026-12-12.md) for the subsequent deployment, evidence and limits. A submission-video link is not yet recorded.

## Citizen and control-room dashboards

| Workspace | Synthetic demo | Signed-in route | Actions |
| --- | --- | --- | --- |
| Citizen | `/demo?view=citizen` | `/citizen` | Write a report, attach or record media, follow the review status of your own submissions |
| Control room | `/demo` | `/dashboard` | Review the priority feed, inspect sources, record decisions and track each need |

Registration offers **Citizen** and **Control-room staff**. Both start with citizen permissions. A staff selection records a request. An administrator can open **Profile → Control-room access requests**, verify the account ID, add a note and grant operator access. The next sign-in opens the control room. Apply migration 009 for staff requests and nearby reports.

On the citizen dashboard, **Use my location** requests browser permission for a single lookup. SAHAY rounds the search point to two decimal places and uses it to find up to 30 active, confirmed incidents with verified coordinates within 10 km. Citizens see the incident category, severity and distance band. Source messages, exact pins, identities and media stay in the existing private review flow. The synthetic demo uses a sample location in Kolkata.

To try the handoff, open the citizen demo, choose **Write a report**, submit a fictional message and open **View my reports**. Select **Control room demo** to review it, then **Citizen dashboard** to see the outcome. Both views share the same tab’s temporary data until you reload. In the signed-in app, **Refresh status** retrieves the latest review result. A reviewed receipt records a human decision and does not promise dispatch.

For the Advanced MVP, see the [technical report, operating instructions and verification results](docs/ADVANCED-MVP.md).

### Citizen location, warnings and disconnected delivery

- Apply migrations 010–012 in order to enable report-specific location sharing, fallback intake and account-linked weather preferences. Restart the web server and worker after configuring an integration.
- Open **Your area** in the citizen header. **Detect my location** requests a fresh device position in both the demo and signed-in workspace. Check the coordinates and device accuracy, adjust the pin on the map, or enter a street or landmark. **Remember this pin on this device** saves the full point locally when you confirm. District matching receives coordinates rounded to two decimal places and can suggest a nearby postal locality. Search also accepts locality names and six-digit PIN codes. Confirm the warning district and bulletin language before saving. Locality searches use SAHAY’s indexed [GeoNames directory](domains/locations/SOURCES.md).
- **Rain warnings** relays active official SACHET bulletins for the selected district. It displays the issuer, original guidance, language and validity. Feed outages show the last check. The public demo uses a labeled exercise. [Source and district directory notes](domains/weather/SOURCES.md)
- Each submitted receipt offers a private one-time position or **15-minute live location**. Location acquisition needs permission and HTTPS or localhost. Keep the web page visible during live sharing. An operator opens the reporter point separately from the verified incident site. Offline stops pause device tracking immediately and queue revocation. The server also enforces the live expiry.
- Apply migration 013 to enable **Responding team location** on a report. An operator or administrator opens the original source in the review desk, confirms a team is responding, and shares its name, status and manually selected position. The report owner can see that private update on their receipt and open the point in Maps. Update times distinguish these control-room reports from live GPS; every share expires after 30 minutes unless updated. Staff can stop sharing, and closing or relinking the incident clears the position. Reopening does not restore it. This records a human-confirmed response update and does not automatically dispatch a team or calculate arrival times.
- In a citizen text or media report, **Choose incident location** offers device detection, area and PIN-code search, a typed landmark, and a map. A locality search adds a place name. To attach a precise pin, use the device position at the incident or move the map beneath the pin and confirm. A keyboard user can pan with arrows and press Enter. Offline reporting still accepts a landmark or manually entered coordinates.
- The worker checks opt-in delivery every three minutes when configured. Run `npm run alerts:configure -- <public-project-email-or-https-page>` with the project's actual sender contact to generate the VAPID pair in the ignored local environment. Restart the web server and worker. For hosted services, supply `WEATHER_VAPID_PUBLIC`, `WEATHER_VAPID_PRIVATE` and `WEATHER_VAPID_SUBJECT` in their server environments. Citizens enable notifications on each supported device. On iPhone, open the installed Home Screen web app.
- Optional weather texts require a configured Twilio messaging service and `WEATHER_TWILIO_ACCOUNT`, `WEATHER_TWILIO_TOKEN` and `WEATHER_TWILIO_SERVICE`. The worker uses the account's confirmed phone only after a separate opt-in. Phone verification through SAHAY also requires a configured Supabase Auth SMS provider. Delivery depends on local carrier coverage and the provider's sender, consent and template requirements.
- The hotspot exercise runs locally with `node --import tsx scripts/relay.ts --local-demo`. A real station needs a local access point and persistent storage. It can accept a report during a backhaul outage, then forward when connectivity returns. The gateway and station guide covers inbound SMS setup, receipts and a disconnected exercise. [Fallback delivery guide](docs/DELIVERY.md)

## Local setup

1. Install Node.js 22.x (22.14 or later within that major version) and run `npm ci`.
2. Copy `.env.example` to `.env.local`. Keep `.env.local` and `.env` ignored. The worker reads `.env.local` first, then `.env`; never paste a secret into chat or commit one.
3. Run `npm run dev`, then open `http://127.0.0.1:3000/demo`.
4. Configure Supabase as below. Run `npm run worker` in a second terminal for queued AI/media processing. Without the worker, reports remain queued; review and intake remain available.

## Environment

| Variable | Where | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Next.js + worker | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Next.js | Browser-safe project key; RLS still required |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Next.js | Optional legacy public-key alternative |
| `SUPABASE_SERVICE_ROLE_KEY` | Worker and server-side fallback intake | Private database credential for processing jobs and accepting authenticated gateway reports |
| `MODEL_API_KEY` | Worker only | Private current Meta API credential |
| `AI_PROVIDER` | Worker | `meta` by default. Also accepts `gemini` and explicit legacy `llama` |
| `GEMINI_API_KEY` | Worker or evaluation CLI | Private Google-issued credential when `AI_PROVIDER=gemini` |
| `GEMINI_MODEL` | Worker or evaluation CLI | Gemini model enabled for the account and compatible with structured output |
| `META_MODEL` | Worker | Configurable documented model; example `muse-spark-1.3` |
| `META_API_BASE_URL` | Worker | Documented current base `https://api.meta.ai/v1` |
| `LLAMA_API_KEY`, `LLAMA_MODEL` | Worker | Optional explicit legacy API configuration |
| `AI_MAX_CALLS` | Worker | Explicit shared lifetime reservation ceiling, integer `1..25`; missing, `0` or invalid disables paid work and retains manual review. Not a dollar budget. |
| `AI_RPM` | Worker | Actual model/ASR requests per worker, default 12/minute |
| `WORKER_CONCURRENCY` | Worker | Concurrent jobs, default 2, maximum 4 |
| `APP_ORIGIN` | Next.js | Exact deployed site origin; local `http://127.0.0.1:3000` |
| `NEXT_PUBLIC_SITE_URL` | Next.js | Auth callback site URL |

The current Meta adapter uses `POST /v1/chat/completions` with strict structured output; ASR uses the separately documented `POST /v1/asr/transcribe` with PCM WAV. Credentials and entitlement must match the selected endpoint/model. No live Meta request was made without a configured key. Legacy Llama credentials are not silently routed to a new host. See [official Meta documentation](https://dev.meta.ai/docs/overview).

## Supabase setup and migrations

1. Create a Supabase project and set its URL and publishable key locally. Put the service-role key in the worker's private environment and the web server's private environment if using SMS or hotspot intake.
2. A fresh installation needs the canonical files in `supabase/migrations/` in filename order, including the later dated security and reliability migrations. Review them before applying through the Supabase SQL editor or CLI. For an existing project, reconcile its migration history and apply only unapplied migrations. The configured hosted project already includes the three approved 12 December updates; do not replay them. Deferred proposals in `docs/proposals/` are not installation migrations.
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

Direct resumable uploads keep large media out of Vercel request bodies. The separate Node worker validates signatures, dimensions, durations and sizes; strips metadata; normalizes video; extracts up to four timestamped frames per clip; and processes audio separately. Visual observations never establish exact location or population and are not summed across frames. Voice is limited to 60 seconds and video to 30 seconds. Exact source text and reported location are retained in a separate private, immutable evidence layer. Operational records and model inputs use PII-masked copies; authorized access to exact sources is ownership/role checked and audited. Pattern masking does not guarantee complete de-identification. Media is **not** automatically face/voice redacted; use synthetic media only.

See [the workflow architecture](docs/ARCHITECTURE.md), [implementation plan](docs/superpowers/plans/2026-12-07-next-supabase.md), and version-controlled migrations for the complete structure. The older `apps/` implementation remains a tested reference and supplies reusable provider/media modules; root Next.js is the primary app.

## Reading reports across languages

Intake accepts Indian-language text in native scripts, Roman letters and mixed-language messages. The extractor can identify two- and three-letter language codes and optional script tags. Uncertain input goes to a human reviewer. Coverage and accuracy vary by language and dialect. The existing urgency rules cover English, Hindi and Bengali. Reports identified in other languages require a human urgency assessment.

Each source has **Read translations** in the review desk. The worker requests English, Hindi and a regional reading in the same call for a short report. Longer reports use bounded chunks. Captions and available transcripts are translated, with the original evidence kept alongside them. Each call shares the worker’s rate limit and budget. A missing or failed translation stays unavailable.

All 28 states and eight union territories have editable reading defaults. West Bengal defaults to Bengali, Maharashtra to Marathi and Tamil Nadu to Tamil. At intake, select a state or override the regional reading language. A bulk selection applies to the whole batch. Without a selection, a clearly reported state can supply the default. An unknown state leaves the third language open. If Hindi or English is the local choice, its existing reading carries the regional label. These defaults are product choices for a multilingual population. [Indian government overview of linguistic minorities](https://sansad.in/getFile/annex/269/AU132_H0oMbi.pdf?source=pqars)

Apply the migrations in order and run a worker with the selected AI provider for new live reports. Older reports have no generated translations until reprocessed. The synthetic demo includes handwritten examples in **Water rising near school** and **Blocked road**. Newly entered demo text stays local and makes no model calls.

WhatsApp export import and grouping by confirmed locality and need are proposed only; they are not implemented. The existing bulk-message entry does not connect to a personal WhatsApp inbox or parse a chat export. See the [proposed design](docs/superpowers/specs/2026-12-11-whatsapp-intake-design.md).

## Testing

```sh
npm run typecheck
npm test
npm run build
npm run test:e2e # Chrome locally; CI installs Chromium
```

Tests exercise malformed provider responses, source grounding, prompt injection, unknowns, multilingual fixtures, private media, real synthetic FFmpeg processing, Postgres policies/lifecycle, stale workers and UI controls. Local S3 fixture and filesystem-link tests require normal loopback/filesystem permissions. PGlite tests verify SQL but do not certify hosted Supabase Auth, email, TUS or Realtime. The Trust panel shows **Not evaluated yet** until a labelled model evaluation has actually run. `npm run evaluate` defaults to offline dataset inspection and makes no model calls or accuracy claim. Explicit `npm run evaluate -- --live` requires the selected provider key, shared reservation database and enough remaining reservations for all 20 development cases; every attempted call consumes the same approved `AI_MAX_CALLS` budget and RPM gate. A completed live run writes `eval/results.json`; redeploy to include that result. With the last observed 20/25 reservations, this 20-case live evaluation must refuse to start. Development safeguard tests are not model accuracy metrics.

The [verification record](docs/VERIFICATION.md) is the source for dated test counts, production-build results and hosted checks. A passing checkpoint does not certify later code changes. Storage fixtures require normal local junction/loopback permissions; their initial restricted failures passed unchanged with those permissions. Regressions cover duplicate comparison, stale hosted responses and safe provider-failure logging. The separately completed hosted synthetic rehearsal is described above; live email confirmation and recovery also passed. See the [hackathon release checklist](docs/HACKATHON-READINESS.md).

`npm run evaluate:baseline` audits the development labels without a provider, private configuration or network calls. It reports positive-label support and an always-abstain baseline beside critical/immediate-danger misses. The current development set has no positive injury labels; agreement on Unknown fields must not be presented as validated AI accuracy. This diagnostic never writes `eval/results.json` and refuses live-mode flags. See the [judge audit](docs/JUDGE-AUDIT-2026-12-13.md) for reproduced policy defects and validation limits.

## Deployment

The current deployment runs the website on Vercel and a separate Singapore worker on Railway. Follow the [deployment guide](docs/DEPLOYMENT.md) and [Vercel release record](docs/VERCEL-RELEASE-2026-12-12.md) for the observed status, runtime settings and private variables. The approved deployment uses one worker with concurrency 1 and a cumulative `AI_MAX_CALLS=25` ceiling. The recorded 12 December 2026 ordinary-user check found **20 reservations, leaving 5**; short text reports normally need two calls and media/races/retries can require more. This is a call limit, not a currency cap. No paid upgrade was performed.

1. Before publication, review ignored files and run the checks above. Keep `.env*` except the blank `.env.example`, `.data/`, private media, runtime databases and keys out of the public repository. Source visibility and website deployment are managed separately.
2. Keep web and worker on the same intended source revision. The worker needs FFmpeg's platform binary, writable temporary space and outbound access to Supabase and the selected model provider. A Vercel request handler is not the media worker. The supplied Vercel configuration serves the website; `Dockerfile.worker` serves the separate Railway worker.
3. Live confirmation and password-recovery delivery passed. Retain email confirmation, SMTP IP blocking and the approved call budget when inviting users. The hosted small-image/report rehearsal passed; large uploads, voice/video transcription, push delivery and workload limits need their own checks. A public demo should display synthetic data and the prototype disclaimer.

The operator can create a resource ledger at `/resources` and monitor actual jobs at `/system`. For a disposable local multi-connection PostgreSQL test, run `npm run test:concurrency` as described in the technical report. This exercises locks independently of PGlite.

## Remaining work

The website, configured Supabase project and Singapore worker are deployed; see the [latest release record](docs/VERCEL-RELEASE-2026-12-12.md). The hosted authenticated report/small-image/AI/review/receipt/location flow passed within the documented limits. Remaining checks include physical-phone GPS and offline behavior, full backup/restore, realistic hosted load, larger media workloads, other provider paths, and a measured model benchmark. A submission recording is also pending. The source repository is public; the separate Cloud Run deployment has not been completed.

Unfinished optional enhancements: full Hindi/Bengali interface translation, timed Simulate Night replay, and an independently validated evaluation dataset. Multilingual source processing and synthetic benchmark fixtures are implemented. Orphan-object reconciliation after ambiguous database/storage outages also remains: the worker preserves possibly referenced playback in that exceptional case.

## Tools used

Next.js, React, TypeScript, Tailwind CSS, shadcn-style Radix primitives, Supabase JS/SSR, Zod, Lucide, Leaflet/OpenStreetMap, tus-js-client, FFmpeg/FFprobe, Sharp, Vitest/Testing Library, PGlite and Playwright. The map uses OpenStreetMap attribution; no paid map provider is required.
