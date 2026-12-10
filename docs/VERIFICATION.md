# Local verification

Verified on Windows with Node 22.14.0. All data and media used in tests are synthetic.

## Application and build

- Strict TypeScript check passed. Route types are generated before tsc for fresh checkouts.
- Development-only debugging is allowed by CSP; production excludes eval. Both policy branches have regression tests.
- Next.js 16.5 production Webpack build passed; protected routes render dynamically.
- The public synthetic dashboards are `/demo` for the control room and `/demo?view=citizen` for citizens. Live routes redirect to `/setup` until Supabase is configured.
- The Chrome suite runs ten scenarios each on desktop and emulated Pixel 7. All **20 checks passed** against the production build. Both profiles submitted a citizen report, recorded a rejection in the control room and saw the sender’s receipt update. Both also submitted a video from citizen intake at 320 pixels. Coverage includes regional-language readings, Focus view pagination, keyboard focus, nested review dialogs, filtering by need name and navigation at 320 pixels with reduced motion. Both profiles played the labelled demo clip and submitted a local video, returned to its feed card and verified that playback advanced after a single click.
- The original workflows are also exercised, including chart expansion, independent need resolution, protected-route redirects, unconfigured sign-in and secret-free health/configuration responses. Desktop and mobile screenshots were inspected locally.
- An earlier production dependency audit found zero known vulnerabilities at the time of that check.

## Automated safeguards

The complete Vitest run passed **332 tests across 36 files**. HTTP route tests cover masked bulk submission and replay, version conflicts and role checks during review, and signed playback for ready media. Feed regressions cover database ordering for tied priorities, late pagination responses after a filter change, PII masking in synthetic intake, and invalidating verified coordinates when an operator edits a place.

Coverage includes exact source grounding, multilingual/mixed-language fixtures, null unknowns, malformed model responses, prompt injection, independent urgency/severity, visual provenance, conservative duplicate detection, private media, real synthetic FFmpeg processing, ASR format boundaries, durable retries, stale-worker fencing, call budgets, bulk idempotency, role boundaries, source immutability and independent resolution.

PGlite executes all four versioned PostgreSQL migrations. Receipt tests verify sender isolation, PII masking and status updates after review. Citizen accounts cannot read incident rows, including confirmed incidents. HTTP tests cover denial of citizen access to the operational feed, incident detail and audit routes. Database tests include 100-message bulk acceptance and exact replay without duplicate rows/jobs/rate usage, private buckets and policies, denial of role escalation, direct-RPC PII masking, canonical-source lifecycle protection, need-based queue ranking, audit records, publication setup and all-needs resolution. Translation tests cover regional choices, unavailable languages, changed numeric claims, privacy masks and writes by expired workers.

The evaluation CLI explicitly declined to run without a key and wrote no fabricated metrics.

## Pending hosted integration

- Actual Supabase project, Auth email delivery, sign-in/recovery, Storage resumable upload, signed playback and Realtime transport.
- Authenticated Meta model/transcription calls and account/model entitlement.
- Measured model benchmark. The Trust panel remains **Not evaluated yet** until `npm run evaluate` succeeds; safeguard tests do not establish model accuracy or zero hallucinations.
- Hosted worker operation and deployment of the supplied Docker image (not locally built).
- Orphan reconciliation after ambiguous storage/database outages. The worker preserves potentially referenced playback rather than deleting it after an inconclusive reconciliation.
- Public GitHub publication and hosted URL. The connector can modify existing repositories but exposes no new-repository creation action; the browser publishing check encountered a different signed-in account and a 2FA verification screen. No repository was created under that account.

The user chose to configure Meta and Supabase later. No live credentials were fabricated, exposed, committed or used in tests. No paid infrastructure was provisioned. Full Hindi/Bengali interface translation and timed night replay remain optional unfinished enhancements.
