# Latest release

The approved Vercel limited public beta is at https://sahay-livid-nine.vercel.app, with the continuous worker retained on Railway. See [the 12 December Vercel release and verification record](VERCEL-RELEASE-2026-12-12.md) for current deployment IDs, applied SQL, tests and remaining recovery risks. Historical records below describe earlier releases; GitHub push remains paused.

# Railway deployment

Run the website and processing worker as two services in one Railway project and environment, built from the same source revision. Use Linux **amd64/x86_64**: the current `ffprobe-static` dependency does not include a Linux ARM64 binary.

## Earlier local checkpoint — 12 December 2026

The latest local fixes passed 787 unit/database tests, 84 desktop/mobile browser checks, nine shutdown fault proofs, both frontend builds and six real local PostgreSQL checks. **This build is not deployed.** The user has paused migrations, deployment and GitHub push. The two pending SQL files remain unchanged/unapplied; four earlier hardening migrations were already applied before that hold. Do not deploy the new website without its required approved database functions. See the [current readiness report](PRODUCTION-READINESS-2026-12-12.md), [migration safety audit](MIGRATION-SAFETY-AUDIT-2026-12-12.md) and [local verification commands](TESTING.md). Deployment records below describe earlier hosted releases.

## Observed deployment — 2026-12-12

- Current website: `6b9d85ab-d1e2-4bb6-8728-619461a66d04`, **SUCCESS**. Current worker: `6d4e3716-3f2c-4a84-9cad-ceddff4154af`, **SUCCESS**. They include the reviewed account-isolation, notification-cleanup and worker retry/state/error fixes. The worker remains in Singapore with the existing resource/concurrency settings and approved 25-call ceiling; its post-deploy heartbeat is fresh.
- The release source passed 621 unit/database tests across 71 files, its production build/TypeScript and all 82 desktop/mobile-emulation browser checks. The complete hosted staff two-tab account-isolation and victim/rescuer tracking/consent/Stop/sign-out/closure drill passed with exact cleanup and confirmed Chrome child exits. Public routes/redirects/33 assets and 12 real map tiles passed. See the current [verification record](VERIFICATION.md) for fixture scope and limits.
- Migration `20261211165417_optimize_policy_and_foreign_key_lookups` is applied. Both optimized policies and all 20 FK indexes were independently verified; access rules and grants are preserved. Do not replay applied migrations.
- Independent SQL found no temporary accounts, fixture reports/incidents or active/failed jobs. AI usage remains 18 of 25. Free/trial hosting, existing credentials, Brevo IP blocking and its single approved address are unchanged. No paid upgrade, Git commit or GitHub push was made.

## Observed deployment — 2026-12-11

- Subsequent verification of the same deployed website passed the complete hosted browser/API drill, including both account logins, victim/responder tracking, consent, sign-out, closure and exact cleanup. The repaired verification runner closed its owned Chrome process gracefully in 873 ms and exited 0. The existing production build also passed all 82 desktop/mobile-emulation browser checks, including ten offline scenarios across the two profiles. No redeployment or GitHub push was needed for the runner repair. See the latest [verification record](VERIFICATION.md).

- Previous login-readiness deployment: `5c130fb2-acb6-4994-a10e-a6078cc3268d`, **SUCCESS**. It fixes account forms accepting native submission before hydration. The updated source passed 576 unit/database tests, the production build and eight slow-script form checks in desktop and emulated mobile Chrome. Actual hosted browser checks with fictional GPS and supplied tile images passed both account logins, victim/responder GPS, consent, map markers, movement, arrival, revocation, Stop and sign-out; each signed-out account's fresh rescue-page request redirected to an interactive login form. A separate hosted API drill passed closure invalidation and exact cleanup without AI calls. The separate public-map check decoded 12/12 real tiles, and public routes/protected redirects/33 assets passed. Migration `20261211102533_live_rescue_tracking` remains applied. The worker image and 25-call AI limit were unchanged at this checkpoint. No GitHub push was made. See [tracking instructions](LIVE-TRACKING.md) and [verification](VERIFICATION.md).

- Previous tracking/map-label deployment: `e8672c19-0162-49d6-8d39-8df952cee815` reached **SUCCESS**. The reviewed tracking build passed 74 browser checks, and the CSS-only label correction passed six focused desktop/mobile map checks. The actual hosted map loaded 12/12 real tiles with readable labels.

- Previous map repair deployment: `34ce8d78-ffb7-4c16-a752-928d6a11a435`, **SUCCESS**. It repairs blocked overview tiles with the canonical OpenStreetMap URL and origin-only referrer, and restores map SVG dimensions so markers can be clicked. Production build, two security-header tests and ten desktop/mobile map checks passed. The live site visibly rendered real streets; marker popup and original-source review worked. The site-wide referrer policy, worker and AI budget are unchanged. See the [map verification record](VERIFICATION.md).
- Public website: <https://sahay-web-production.up.railway.app/login>. Website and worker Docker builds succeeded; both Railway replicas are online on the approved free/trial account. No paid upgrade was performed.
- Migration 013 is applied in the configured Supabase project as `20261211033015_responder_locations`. Do not replay already-applied migrations.
- Production Site URL and exact dashboard/recovery callbacks are saved in Supabase Auth. The selected first administrator is verified and has administrator access.
- Public health/config, demo, login, registration and postal search returned HTTP 200. Protected dashboard/system pages redirect unsigned visitors to sign-in. All 34 referenced JavaScript/CSS assets loaded; the configured private Supabase, model and VAPID keys were absent from the checked pages/assets.
- The worker runs one replica with concurrency 1 in Singapore (`sin`). Deployment `53cf42df-826d-4f37-8bbf-91bfd533e3ad` succeeded. Moving from US East resolved the tested Meta generation HTTP 404; the key and code were unchanged in the regional experiment. Supabase confirms a fresh configured heartbeat and no active jobs after cleanup.
- `AI_MAX_CALLS=25` is the explicitly approved cumulative shared ceiling. After diagnosis and the successful rehearsal, **18 reservations are used and 7 remain**. This is a call limit, not a currency cap; do not reset or raise it without authorization.
- The hackathon patch passed 492 unit/database tests, 68 desktop/mobile browser checks and its production build. It repairs duplicate comparison and hosted linked-source state. Website deployment `bd425e5f-3cf9-4736-aebe-9399bf1264f7` succeeded; its post-deploy public-route, redirect and 34-asset checks passed. The new deployment activates the disabled-sleep setting to avoid a judging cold start; resource limits and the free/trial-only budget are unchanged.
- The hosted rehearsal passed authenticated report/small-image processing, actual Meta extraction and English/Hindi/Bengali readings, three independent needs, partial resolution, private playback, staff review, owner receipt and manual responder sharing/update/stop. The synthetic drill, exact media objects and two temporary accounts were cleaned up. Safe diagnostics contain allowlisted codes/status only, without source text or credentials; all 499 unit/database tests passed after that addition.
- **Public email signup and recovery passed:** Corrected Supabase's SMTP username to the existing Brevo login and, with explicit approval, authorized only the observed Supabase sending IP `52.74.233.181`. SMTP IP blocking stays enabled; the stored key was not read or replaced. Brevo delivered real confirmation and recovery emails to a disposable alias of the owner's Gmail.
- The live email test found a separate callback bug: successful authentication redirected to the container's `0.0.0.0:3000` address. Both callback branches now use the trusted configured `APP_ORIGIN`; destination allowlisting and code exchange are preserved. Deployment `0f4d8026-6e47-46af-8662-23824e77b933` succeeded. Production checks verified the public callback origin, protected redirects and all 34 browser assets without configured private keys.
- After deployment, public unconfirmed signup, actual email delivery, confirmation through the hosted PKCE callback, authenticated citizen-page access, password login, recovery delivery/callback, temporary password replacement and login with the replacement all passed. The exact test account was deleted after global sign-out; an independent database query found zero remaining email-QA accounts. Passwords, cookies and links stayed in memory; link handoff was encrypted. This check made no reports or AI calls.
- An earlier source checkpoint passed **509 unit/database tests across 61 files**, TypeScript, the production build and **34/34 desktop plus 34/34 mobile browser checks**, each isolated profile exit 0. The initial combined browser run had a Windows worker-shutdown stall; see the [verification record](VERIFICATION.md). Regressions cover the callback's internal-host failure and a misleading citizen receipt label: completed processing now says “Processing complete,” including when assessment is unavailable and human review is needed. Browser TUS/Realtime, large media, ASR, push and sustained capacity remain separate checks.
- Email confirmation/recovery uses PKCE: complete the link in the browser context that initiated the request. The live SDK/cookie test preserved that context; opening links in a different browser/device was not verified. Keep the approved IP restriction and 25-call AI limit; new sending IPs require separate verification and approval.

## Service settings

| Setting | `sahay-web` | `sahay-worker` |
| --- | --- | --- |
| Source/build context | Repository root `/` | Repository root `/` |
| Builder | Dockerfile | Dockerfile |
| `RAILWAY_DOCKERFILE_PATH` | `Dockerfile.web` | `Dockerfile.worker` |
| Start command override | Leave empty; use Docker CMD | Leave empty; use Docker CMD |
| Replicas | 1 | 1 |
| Region | US East (`iad`) | Singapore (`sin`) |
| Runtime limit | 0.5 GB RAM, 1 vCPU | 0.5 GB RAM, 1 vCPU |
| Serverless/sleep | Disabled for the hackathon release | Disabled |
| Restart policy | On Failure | On Failure |
| Healthcheck path | `/api/health` | Leave empty; background process has no HTTP listener |
| Healthcheck timeout | 300 seconds | Not applicable |
| Networking | Generate an HTTPS public domain | No public domain or port |
| Volume | None required | None required |

Set these through the Railway service settings/API. `RAILWAY_DOCKERFILE_PATH` selects each custom Dockerfile. New services cannot use `railway.json` or `railway.toml`: Railway has deprecated that configuration format. See the official [Dockerfile guide](https://docs.railway.com/builds/dockerfiles), [configuration notice](https://docs.railway.com/config-as-code), and [healthcheck guide](https://docs.railway.com/deployments/healthchecks).

Use only the existing free/trial allowance; these settings do not authorize paid upgrades. The website is configured to remain awake for judging; after the event, enable sleeping and redeploy if conserving credits takes priority over first-request latency. Sleep changes apply when a new container is deployed. Keep the worker awake so queued reports and weather checks continue without incoming web traffic.

The web command binds `0.0.0.0` and uses Railway's injected `PORT`; `EXPOSE 3000` is only the default-port metadata. Do not override the command with a development server. The worker runs Node directly so it receives shutdown signals. It needs writable temporary space and outbound HTTPS to Supabase, the selected model provider, official SACHET feeds and enabled push/SMS providers. Durable jobs and media remain in Supabase, so no local database, Redis or persistent disk is needed. Both images install their own Linux dependencies; local `node_modules` is excluded.

## Variables

Supply variables in Railway, using the existing Supabase project and provider account. Never include `.env` files, private keys or a local Windows CA bundle in a deployment archive/image. The Dockerfiles accept only the following browser-safe build arguments; changing one requires rebuilding the web service.

| Variable | Web | Worker |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Build + runtime | Runtime |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Build + runtime | Not needed |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Optional legacy alternative to publishable key; build + runtime | Not needed |
| `NEXT_PUBLIC_SITE_URL` | Exact deployed HTTPS origin; build + runtime | Not needed |
| `APP_ORIGIN` | Exact same HTTPS origin; runtime | Not needed |
| `SUPABASE_SERVICE_ROLE_KEY` | Private runtime, for enabled SMS/hotspot intake | Private runtime, required |
| `AI_PROVIDER` | Not needed | `meta` |
| `MODEL_API_KEY` | Not needed | Private runtime, required for Meta AI |
| `META_MODEL` | Not needed | Existing configured model (`muse-spark-1.3`) |
| `META_API_BASE_URL` | Not needed | `https://api.meta.ai/v1` |
| `AI_MAX_CALLS` | Not needed | Explicit integer `1..25`, approved shared cumulative reservation ceiling. Missing, `0`, invalid or above-25 values disable paid work and retain manual review; never raise/reset without authorization. |
| `AI_RPM` | Not needed | `12` per worker |
| `WORKER_CONCURRENCY` | Not needed | `1` for the trial runtime limit |
| `WEATHER_VAPID_PUBLIC`, `WEATHER_VAPID_PRIVATE`, `WEATHER_VAPID_SUBJECT` | Private runtime; existing matching trio | Private runtime; same trio |
| `GOOGLE_GEOCODING_KEY` | Optional private runtime for district lookup | Not needed |
| `WEATHER_TWILIO_ACCOUNT`, `WEATHER_TWILIO_TOKEN`, `WEATHER_TWILIO_SERVICE` | Optional private runtime to enable weather SMS | Optional private runtime; same configured trio |

Keep the VAPID subject's existing valid public contact. Weather SMS remains disabled until a Twilio messaging service is configured. Inbound SMS and hotspot variables are separate optional integrations documented in [DELIVERY.md](DELIVERY.md). Do not add Meta credentials to the web service or any private credential to a `NEXT_PUBLIC_` variable. Do not pass private credentials as Docker build arguments. The build's CPU/heap limits apply only while building, and the final web image runs as the unprivileged `node` user with a writable `.next` cache.

## Activation and verification

1. For a new, empty project, apply the Supabase migrations in filename order. For this existing hosted project, inspect catalog definitions and migration history first, then apply only the reviewed missing changes. Its older history is incomplete; blindly replaying the directory can fail or replace existing definitions. Confirm private raw/processed Storage buckets and policies are available. Never reset a populated database to reconcile history.
2. Configure both services and their variables before deploying. Generate the web domain, set `APP_ORIGIN` and `NEXT_PUBLIC_SITE_URL` to that origin, then rebuild. Set Supabase Auth's site URL to that origin and allow its `/api/auth/callback`, recovery/reset redirect paths. Configure reliable email delivery and verify the intended first administrator.
3. Deploy the web service and require a successful `/api/health` check. This checks the web process, not database, mail, AI or worker readiness. Confirm `/demo`, sign-in, locality search and offline capture load over HTTPS.
4. Start the worker once. Look for `worker_started` without repeated `queue_unavailable` or `pulse_unavailable` logs. In the signed-in control room's `/system`, confirm its heartbeat remains fresh across at least two 30-second intervals. Railway's HTTP healthcheck is only a deployment check, so inspect this heartbeat for ongoing worker readiness.
5. Submit a synthetic report and a synthetic media upload through a real signed-in account. Verify queue completion, private media playback, a human review update, another account's access denial, and the audit trail before inviting users. Confirm opted-in push delivery separately; never interpret a successful healthcheck as proof of notification delivery.

Keep one worker initially. The 1536 MB build heap cap is separate from the 0.5 GB runtime limit. Check hosted memory use during the synthetic media smoke check; an image startup check alone does not establish that the largest allowed uploads fit the trial limit. `AI_MAX_CALLS` limits call count, not currency; configure the existing hosting/model account's spending controls before live use. Remote Linux image builds, hosted startup and real integration smoke checks must be observed before calling this deployment verified.
