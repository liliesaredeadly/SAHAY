# Vercel limited public beta — 12 December 2026

This record supersedes the earlier local-only deployment hold. The owner subsequently authorized a GitHub push to the private [liliesaredeadly/SAHAY repository](https://github.com/liliesaredeadly/SAHAY); that source upload is separate from this completed Vercel deployment. SAHAY remains human decision support, with no automatic emergency dispatch.

**Later ordinary-user check:** the [visible citizen journey](USER-JOURNEY-2026-12-12.md) passed login, real map/PIN selection, one UI/outbox report submission, private original, page-refresh persistence, mobile readability, processing completion and logout/access denial. Meta produced English/Hindi/Bengali readings with no stored error. Exact temporary server records/account were removed; 37 nonfixture data digests were unchanged. This used two calls: **20/25 reserved, 5 remaining**. The separate oversized-audit and staff-helper workflows below remain unexecuted; the original core helper's six-remaining admission gate is no longer satisfied.

The frozen runtime/test/configuration identity is **455 files**, SHA-256 manifest digest `69ccad15462f972f7589a06efb9168e2cd0784cc45a6ff8da6db71f2d3b79bc0` (`.data/vercel-source-manifest.json`). Documentation and ignored verification helpers are excluded. The six previously exercised Chrome-runner files still match the earlier nine native/worker shutdown fault-proof source hashes; those fault cases are prior evidence, while all 84 browser journeys were rerun for this release.

## Deployment

- Public application: https://sahay-livid-nine.vercel.app (real Supabase-backed workspaces; `/demo` remains explicitly synthetic).
- Vercel project `sahay`, Hobby plan; Node 22.x, Fluid compute, one Singapore function region (`sin1`). Build machine: free-plan basic. Source upload did not use GitHub.
- Vercel deployment: `dpl_6ZJE1CmEoZZNv373hBh9VybLFuPW`, production promoted after its Linux build completed successfully. No failed production build occurred in this release.
- Existing Railway worker deployment: `776b99df-a275-40fa-b398-f26614457d8e`, successful, Singapore (`sin`), one replica. Existing concurrency 1 and AI RPM 12 were preserved.
- AI ceiling remains **25 cumulative shared reservations**. The pre-check observed 18 used and no nonterminal jobs. No model key was copied to the Vercel web service.
- Supabase default Site URL now uses the verified public Vercel origin. Two exact Vercel dashboard/recovery callback URLs were added with explicit approval; four prior Railway/localhost callbacks remain. Saved configuration was verified after reload.
- Brevo SMTP IP blocking was not changed. Only the previously approved Supabase sending IP remains authorized. After explicit permission for two test emails, fresh sign-up and recovery delivery, PKCE callbacks through Vercel, password login/reset/new login and exact disposable-account cleanup all passed. Authentication links were handled encrypted in memory and were not persisted. Evidence: `.data/vercel-email-verification.json`.

## Applied SQL and preservation checks

The user approved exact reviewed units 01–03 for this limited beta despite the unverified full backup/restore. Optional concurrent indexes (unit 04) remain deferred. Canonical files now match the three recorded hosted migration versions:

| Hosted version | Unit | SHA-256 |
| --- | --- | --- |
| `20261212121720` | Account/profile incident retention | `5b566c17f334565379d5dde1c2d2d3298c7ff1159116b2640147ea4deb9569a9` |
| `20261212121735` | Queue, settings and resource-page reliability | `0aae282aea61fea5a67c50c936b7857c7409e7fe303f91267ca7a8482b7a5914` |
| `20261212121752` | Future authenticated staff state snapshots | `a53384473ebbad962c238a21b4436576f32e3986b76b9ea983ba7a801c137cd4` |

The old two drafts were archived byte-identically outside active migrations. All 19 other migration files stayed unchanged. Frozen historical review comments were intentionally retained inside approved SQL, with current authorization recorded in the proposal README.

An initial automatic approval rejection cited that historical “unapproved” header. No SQL ran on that rejection. A subsequent explicit canonical/proposal hash comparison established exact approved unit-02 identity; the reviewed operation was then allowed. Each of the three apply results explicitly returned `success:true`; migration history and catalog were checked afterward.

Read-only preflight passed 118 catalog/source/privilege checks; post-DDL verification passed 134. All 34 public tables have RLS. New settings privileges and function execution grants match the intended roles; retention and staff audit triggers are enabled. The legacy complete resource-plan definition, owner and ACL remain intact. The capacity writer matches the approved definition.

Privacy-safe row-count/digest checkpoints covered 37 datasets. **36 were identical**, including existing accounts, profiles, incidents, reports, audit logs and retained evidence; only the operational worker heartbeat changed. The new singleton settings seed was the intended additional configuration row. No real incident, account, audit or evidence deletion occurred during migration application.

Checkpoint evidence in ignored `.data`: `vercel-sql-preflight.json`, `vercel-sql-post-integrity.json`, `vercel-sql-post-verification.json`. The saved prior capacity-function definition/owner/ACL is a rollback reference, **not a database backup**. Do not roll back valid subsequent citizen/staff data, replay archived drafts, or drop retention protection as a blanket rollback.

## Release fixes

- Pin supported Node 22.x and exclude local configuration, credentials, tools, caches and test artifacts from uploads.
- Trace only sanitized public evaluation metadata; runtime never falls back to raw evaluation inputs or invents a missing evaluation.
- Bound bulk intake by exact serialized UTF-8 size before transport/admission, preserving editable oversized drafts.
- Budget queue/source page payloads by bytes with exact continuation. Stream oversized individual records and audit history without losing evidence or changing access checks.
- Project only required CSV summary columns, enforce the export byte limit before auditing success, and reject oversized exports clearly.
- Bound weather API refresh to 25 seconds with caller cancellation and shared-reader isolation. Oversized complete weather JSON returns an explicit unavailable response and official-source fallback; no truncated warnings or partial all-clear.
- Preserve the existing location-consent/session fences and Windows owned-process Chrome shutdown fixes described in the broader readiness report.

## Executed verification

| Check | Actual result |
| --- | --- |
| Final unit/database suite, after all late fixes and migration mapping | **826/826 tests, 123/123 files, exit 0** (`vercel-full-tests.log`) |
| Isolated reviewed SQL checker | **18/18**, no hosted calls; optional indexes not installed |
| Vercel Linux install/build/type checking | Passed; Node 22 / Next 16.5; npm reported zero vulnerabilities (`vercel-cloud-build.log`) |
| Public hosted routes/APIs | 12 route checks passed; login/register render, postal location lookup populated, private routes redirect to login on the same origin |
| Public browser assets | 36 downloaded JS/CSS assets passed configured private-value absence checks (`vercel-public-readiness.log`) |
| Private credential exposure | 108 freshly built client files and all 4 configured private values checked; hosted 36-asset scan also checked all 4 values |
| Read-only provider credentials | Meta model-list GET and Twilio account GET both returned 200; no generated content or outgoing messages (`vercel-provider-credentials.json`) |
| Map-provider acceptance | One identified request using the Vercel-origin referrer returned a valid PNG tile; this is not a physical-phone network guarantee |
| Final local fresh TypeScript/build/browser gates | **TypeScript 0, production build 0, 84/84 browser tests (42 desktop + 42 Pixel 7 emulation)**; both native owned Jobs drained to zero, no cleanup failures/timeouts |
| Actual local PostgreSQL concurrency checks | **6/6 passed**, own cluster stopped, port listener and owned PID counts zero; PostgreSQL 19 differs from hosted 17 |
| Hosted authenticated tracking and cleanup | **Passed**: both password logins, cross-tab staff invalidation, victim/team GPS, consent/grants, movement/arrival, revocation/stop, sign-out/protected redirects and closure invalidation; exact fixtures/accounts removed, no AI calls |
| Hosted oversized streamed records and cleanup | **Not run:** automatic approval review stopped it before process creation; awaiting explicit approval for the reviewed synthetic account/incident/audit create-and-cleanup workflow |
| Hosted upload/storage boundaries | Actual Node TUS, outsider denial, owner finalization, cancellation, worker deletion and cancelled-path denial passed. The broader helper then failed on an intentionally denied service-role reservation-table read; its full slot/cleanup test is not marked passed. A separately verified exact recovery removed all fixture accounts/records/objects, with zero jobs and unchanged AI usage. (`vercel-storage.log`, `vercel-storage-recovery.log`, `storage-recovery-post.json`) |
| Hosted worker/provider generation | **Passed for one ordinary citizen UI report** in the later user-requested journey: Meta provenance/latency recorded, no stored AI error, English/Hindi/Bengali readings and scripts present, one terminal job, original retained. Usage increased18→20; five calls remain. The separate image/staff-probe helper was not run. |
| Fresh email delivery/recovery | **Passed**: two approved emails delivered, confirmation/recovery PKCE callbacks authenticated on Vercel, disposable password reset/new login and exact account/session cleanup |

## Remaining limits and readiness

### Prepared final checks requiring explicit authorization

Both ignored helpers passed syntax checks and independent read-only safety review. Neither has been executed. A one-time stream invocation was rejected before process creation by automatic approval review because authorization for these production test-record mutations was not established. No retry or alternative execution path was used.

| Prepared helper | Frozen SHA-256 | Exact scope |
| --- | --- | --- |
| `.data/verify-hosted-oversized-stream.mjs` | `c19ac6cd3a44f7c4983027446f31694c3d89dade855d720506901616bc90146d` | Two confirmed disposable accounts, one synthetic incident/report and two deliberately large audit rows. Verify complete private streamed responses and role denials, then revoke sessions and remove only proven fixtures. No processing job or model calls. |
| `.data/verify-hosted-core.mjs` | `f1d7b64fdeee8e6c6e8afc3dfbcf739e838dbe81a9a890767b51c6a99252144f` | Two more disposable accounts, temporary citizen/operator/field-viewer role probes, one unchanged short synthetic report, one 3.9 KB logo upload, worker/model/translation and private evidence/playback checks, own confirm/reject review, followed by exact scoped object/incident/account cleanup and global sign-out. No need/resource/team dispatch writes. |

Both use existing configured server credentials and existing API permissions; neither changes SQL schema, policies, deployment or GitHub. Unknown acknowledgements or unexpected child records retain labelled fixtures for reconciliation. Normal provider audit records and the charged AI reservation counter remain. When these helpers were prepared, seven reservations remained. The later ordinary-user journey left **five reservations** under the existing absolute ceiling of 25, so the original core helper's six-remaining admission gate is no longer satisfied. No smaller per-test ceiling or new allowance is claimed; Meta usage may be billable separately. Fresh budget/idle gates must pass before any future admission.

### Current assessment

**Limited public beta; not unrestricted production-ready.** No complete production database/Auth/Storage export and isolated restore has been verified, and no offsite recovery destination exists. Free/trial hosting and the cumulative AI ceiling are deliberate constraints, not a large-scale capacity guarantee. Processing failures must retain incoming reports for manual review.

| Severity | Remaining risk or verification limit |
| --- | --- |
| High | Full production backup, encrypted offsite copy and end-to-end restore remain unverified. Existing encrypted local recovery tests use synthetic data only. |
| High | The 25-call lifetime AI budget is finite; no automatic increase or reset is authorized. Manual review remains available when it is exhausted. |
| High | The pilot simulation and isolated concurrency tests do not demonstrate production disaster-scale throughput, multi-region availability or provider accuracy across unseen citizen messages. |
| Medium | Browser GPS tests use fictional coordinates and mobile emulation; physical phones, OS background suspension and real GPS accuracy require field verification. Keep the page visible during sharing; consent, expiry and revocation remain enforced. |
| Medium | Supabase security advisors report 44 [authenticated definer-RPC warnings](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable) and disabled [leaked-password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection); 18 [no-policy information notices](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy) describe intentionally denied private-table access. This is not a clean security-advisor result. Performance/health advisor coverage remains unknown. |
| Medium | Oversized records are serialized/hydrated in memory before streaming; this avoids the hosted buffered-response limit but is not constant-memory processing or a database-egress limit. Weather deadlines cannot preempt synchronous CPU work. |
| Medium | The final hosted oversized-stream and image/staff-probe helper workflows remain unexecuted. The later ordinary citizen report proved text processing, not every media/role/workload combination. |
| Medium | Supported-device offline/background behavior still needs field verification; local browser tests do not establish it for every physical device. |
| Low | No final rerun of the native source security scanner was completed after all changes; source review and regression tests provide bounded evidence. |

Before expansion: verify recovery on an isolated restore target, choose an offsite destination, conduct physical-phone and realistic hosted-load drills, and explicitly authorize sustainable AI/hosting budgets. No paid upgrades or migration index rollout were performed by this release. The later authorized GitHub upload does not change the deployed runtime, database or AI allowance.
