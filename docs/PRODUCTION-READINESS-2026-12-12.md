# Later deployment checkpoint

The [Vercel release record](VERCEL-RELEASE-2026-12-12.md) supersedes the local-only deployment/migration hold described below. Approved units 01–03 are now applied and the limited public beta is deployed. The original local checkpoint remains below as dated evidence, not a claim that those earlier test counts or holds are current. GitHub push remains paused; full production backup/restore remains unverified.

# SAHAY production readiness — earlier 12 December 2026 checkpoint

**Local verification passed. Production activation remains held by the user.** The reproduced live-location synchronization bug and the Windows Chrome/Playwright shutdown failure are fixed in the existing codebase. The corrected source passed 787 unit/database tests, 84 desktop/mobile browser checks, nine shutdown fault proofs, production and legacy frontend builds, and six real local PostgreSQL checks. These results do not certify an undeployed release or unrestricted disaster operations.

The two pending SQL files remain unchanged and unapplied. No deployment, Git commit, GitHub push, production-account test or live model request was made during the resumed local verification. Four earlier migrations had already been applied before the user stopped database work; their status is recorded below.

## What changed

The architecture remains Next.js 16.5/React, Supabase Auth/Postgres RLS/private Storage/Realtime, durable leased processing jobs and a separate Node worker. The retained Fastify/Vite implementation is a reference entry point. Human verification, individual citizen sources, independent needs, expiring location consent and manual response decisions remain. There is no automatic emergency dispatch.

### Latest location fix

The reporter panel previously acknowledged sharing immediately, while a separate rescue-consent panel waited for its five-second poll. The latter could still say a location had to be shared and omit the grant button. A browser test reproduced that failure.

Successful report-location writes and stops now emit a local acknowledgement containing **only the report ID**. Matching visible, online panels reread under the current account. Acknowledgements during an in-flight read coalesce into one follow-up; an older read cannot publish a stale snapshot. Account abort, report change, hiding/offline and unmount discard queued work/private state. The private victim point and grant controls are withheld during invalidation while the already loaded map consent/team view is retained.

Five-second cross-device polling and the click-time session/version checks remain. Sharing GPS does not automatically grant an assigned team access. The victim must explicitly approve it. Fresh focused verification passed 74 tests across seven files; the full browser journey then passed on both desktop and mobile emulation.

### Latest Chrome and test-runner fix

The earlier full browser run stopped after 22 passing checks and a failed location journey, then entered repeated 300-second worker-shutdown waits. The new npm browser-test entry point supervises a dedicated local Next server and a parent-owned Chrome server. Playwright workers connect to that browser rather than owning browser-launch teardown themselves.

On Windows, a private unnamed Job contains the launched runner and descendants at creation, with no breakaway enabled. Native accounting confirms the job drains to zero. Cleanup does not select or kill the user's browser by executable name, profile or port. An independent guard can terminate a timed-out contained tree, including descendants whose parent has exited. No claim is made about undocumented creator-death behavior inside CreateProcessW.

The runner preserves real failure/timeout exits and original assertion artifacts. Desktop/mobile and separate fault cases have distinct output directories so later runs do not erase earlier failure traces. Owned-server readiness and premature server-exit fences prevent accepting a test result after the dedicated server has failed. The documented entry point is npm run test:e2e; direct Playwright invocation bypasses this wrapper. See [local testing instructions](TESTING.md).

### Earlier hardening retained

| Area | Implemented correction |
| --- | --- |
| Security and data integrity | Private immutable exact report/filename evidence before ordinary masking; audited owner/operator/admin reads; denied field-viewer/direct-table access; same-source receipt replay and explicit changed-source conflict; account/global charged-upload limits; trusted cancelled-object cleanup; bounded reference SSE streams. |
| Authentication and recovery | Account/session isolation, cancellation of stale private reads, hydration-safe account forms, trusted callback origin, bounded Supabase/HTTP/upload operations and clearer authentication/profile outage handling. |
| AI reliability | Strict structured validation/grounding; bounded provider/ASR bodies; safe timeout/retry/lease handling; current-danger versus past/negated exercise handling; multi-location ambiguity review; honest media-duration contract; offline-by-default metered evaluation; invalid/missing/above-25 AI limits disable paid work. |
| Queue and review | Full-query server filtering before pagination; older-page refresh; separate query membership/detail cache; linked-source pagination; independent verified-map loading and tile recovery; version-safe human corrections; resource-conflict recovery; paged audit/resource histories; bounded audited CSV; configurable manual waiting indicators. |
| Observability | Actual worker/budget/backlog readiness, recent observed provider/storage/weather outcomes, unknown for stale/unchecked services, privacy-safe errors and bounded process-local web metrics. |
| Local recovery | AES-256-GCM file/manifest encryption, authenticated staged restore, checksum/path validation, portable filename rules and junction containment, plus isolated synthetic database/object recovery tests. |

The initial [audit](PRODUCTION-AUDIT-2026-12-12.md) predates application/test changes. Its coverage inventories traced first-party code and reference entry points: 120 fully read AI/data files and 237 UI/operations files with two installed guides partial. Counts overlap; generated files, binaries and every dependency implementation were not exhaustively reviewed. The independent source-security scan 62c345bc-9e05-42ef-81d3-236ac7889545 found two Medium issues in its original snapshot; both received source fixes and regression coverage. A fresh final native scan was not run. Independent reviewers inspected the latest location and runner changes and their actual proof logs. No Critical issue was established in these bounded reviews; that is not a security guarantee.

## Fresh local verification

Counts describe different test sets and must not be added together as a single suite. Provider transports/model outputs and GPS coordinates were synthetic unless another boundary is explicitly identified.

| Check | Actual result | Evidence and limits |
| --- | --- | --- |
| Full TypeScript and unit/database suite | **787 passed, 117 files; exit 0** | .data/resume-full-check.log. Includes local RLS/independent roles, AI faults, source receipts, media/FFmpeg, backup, queue and session tests. |
| Final TypeScript and whitespace check after runner adoption | **Exit 0** | .data/resume-final-typecheck.log and git diff --check. |
| Next.js production build | **Exit 0** | .data/resume-production-build.log; compile, TypeScript, all 30 generated static pages and runtime evaluation packaging completed. An absent evaluation is honestly packaged as not evaluated. |
| Retained Vite frontend build | **Exit 0** | .data/resume-legacy-build.log; 2,232 modules transformed. This is not the deployed website build. |
| Complete npm browser command | **84 passed, zero failed/skipped; exit 0** | .data/resume-e2e.log: 42 desktop Chrome and 42 Pixel 7 emulation checks, sequential isolated profiles. |
| Browser location and maps | **Both profiles passed** | Victim/rescuer start, explicit access grant, map markers, arrival, revocation, both stops, offline hiding, location failure/manual selection and tile retry. Coordinates/tiles are controlled fixtures, not physical GPS/provider availability proof. |
| Offline browser recovery | **Six cases per profile passed** | Real browser storage/reload/two-tab behavior with local transport fixtures; preserved drafts/files, lost acknowledgements, account transitions and source-key conflicts. No hosted TUS claim. |
| Native shutdown containment | **Six proofs passed** | .data/production-owned-native-proofs.log: exact argument quoting; contained pre-resume failure; parent exit 17 with two surviving descendants, then forced drain; timeout 124; repeated interruption 130; abrupt guard termination after observed containment with three owned PIDs absent. |
| Actual Chrome/Playwright worker lifecycle | **Three proofs passed** | .data/production-owned-worker-proofs.log: success 0; deliberate original assertion/trace retained with exit 1; actual page-reached timeout at 25,010 ms with exit 124. Every completed native job reported zero active members. Expected fault exits are proof inputs, not failures of the final application suite. |
| Complete-profile process cleanup | **Both jobs drained to zero** | Default desktop/mobile run reported runner/browser/server exit and native active=0. Some owned Windows processes required forced cleanup; graceful-only shutdown is not claimed. |
| Real local PostgreSQL | **Six checks passed; server stopped** | .data/resume-postgres-concurrency.log: server statement cancellation, idle transaction termination, idle pool loss, competing incident reviews, final resource unit and concurrent leased claims. Local PostgreSQL 19.0; hosted baseline is 17.12, so this is not version-identical hosted proof. |
| Controlled disaster rehearsal | **100 originals/receipts retained and recovered** | Included in the full suite; reconciliation below. No provider network calls. |
| Encrypted local backup/recovery | **Six tests passed within the full suite** | Five archive/path/junction cases plus synthetic database/object recovery. No production backup was exported or restored. |
| Built-browser credential check | **108 files, four configured private values checked; all absent** | .data/check-built-client-secrets.mjs output. An exact-value scan does not establish every possible secret-disclosure property. |
| Dependency advisory audit | **Zero reported advisories, all severities** | .data/production-hardening-npm-audit.json, recorded earlier on 12 December; dependency versions/lockfile were unchanged by the resumed fixes. |
| Source identity | **Recorded locally** | .data/resume-source-manifest.json records hashes of runtime/test/config source and verification logs; generated output, documentation and private environment files are outside that source identity. |

The original failing desktop log is preserved at .data/production-final-e2e-desktop.log. The newly added test initially used an unsupported Testing Library selector option; it was corrected to an exact regular-expression matcher before the successful whole-suite typecheck. The new runner's own blocking control-read and nondeterministic descendant fixture were also exposed and corrected before the final six-plus-three proofs. Passing historical counts were not substituted for the fresh final runs.

No application tests remain failed or skipped in the final executed local suites. Hosted integration/recovery/capacity checks below remain unexecuted or held; they are not counted as passes.

## Controlled disaster simulation

The selected conservative baseline is **five operator identities, a 100-report synthetic burst and a logical 200 reports/hour**. It is an acceptance scenario, not a measured hosting/AI throughput commitment.

The isolated current-migration PGlite scenario retains 100 exact sources and 100 unique receipts. Ten identical replays return existing receipts; changed-source reuse conflicts. It uses native/romanized Hindi/Bengali, mixed and incomplete messages, repeated reports, contradictory evidence, one synthetic image, independent roles/RLS and 25 local fake-provider reservations.

Injected faults include 429s, network failure, reservation-store failure, a lost commit acknowledgement, AI budget exhaustion and a human correction during extraction. Five operator identities each review 20 incidents and resolve independent needs. The deliberate midpoint is 99 completed jobs and one failed job. An explicit audited operator requeue recovers that job without another provider call or overwriting human closure.

Final reconciliation is **100 done, zero failed, 100 originals, 100 receipts, 101 assessments including the retained failure, and one requeue audit**. Actual provider network calls are zero. Arrival spacing is 18 logical seconds; the adapter is sequential, so neither five simultaneous hosted operators nor real-time 200/hour capacity was tested. Results: .data/disaster-simulation-result.json.

## Coverage of the requested 16 phases

| Phase | Implementation and proof | Remaining operational boundary |
| --- | --- | --- |
| 1. Audit | Initial prioritized audit, source inventories, independent security and implementation review. | Bounded source scope; no exhaustive dependency-internals guarantee. |
| 2. Deployment stability | Fresh production build, direct/protected-route/form browser checks, bounded auth/network handling, sanitized runtime packaging and browser-bundle secret scan. | New web/worker deployment and Linux image/startup checks are held. Current hosted image is older. |
| 3. Supabase/database security | Local RLS/role isolation, exact private sources, idempotency, quotas and retention/snapshot regression tests. Earlier metadata reported all 33 public tables RLS-enabled. | Two SQL files remain unapplied; effective permissions/recovery and current hosted negative tests require approval and execution. |
| 4. AI reliability | Structured validation, grounding, bounded bodies, retry/timeout/lease fences, honest media persistence and capped paid work. | No live model semantic-accuracy or current provider-entitlement guarantee. |
| 5. Multilingual testing | Native/romanized Bengali/Hindi, English/Hinglish, mixed/emoji/misspelled/incomplete, conflicting and exercise cases in local regressions. | Real dialect/translation/critical-miss acceptance needs independent adjudication. |
| 6. Prioritization | Serious uncertain evidence remains reviewable; need urgency, human correction, audited configurable waiting indicators. | Thresholds start disabled; approved hosted administrator configuration is required. No automatic dispatch. |
| 7. Duplicates | Source-relative time window, stable bounded candidate pages, location/category/time/fact checks and human linking. | Bounded search may miss a candidate and reports that limit; no model duplicate-accuracy claim. |
| 8. Realtime dashboard | Server query/pagination, older-page/query invalidation, reconnect/visibility handling, complete need hydration, separate map paging and recovery. | Browser fixtures are not hosted Realtime delivery/load proof. |
| 9. Human review/audit | Role/version/capacity checks; confirm/edit/reject/resolve; complete source/audit paging; snapshot DTOs; bounded privacy-safe audited CSV. | Snapshot/policy RPC migration held. Live paged export is not a transaction-wide snapshot. |
| 10. Error recovery | Network/auth/upload bounds, durable receipts/drafts, fenced jobs, manual review after AI failure and recovery boundaries. | Hosted provider/Storage/restart failures remain separate rollout tests. |
| 11. Observability | Observed/stale/unknown service states, effective worker budget/backlog/storage, safe failure references and limited-scope process metrics. | Fresh deployed observations and alert ownership remain operational work. |
| 12. Performance | Bounded inputs/outputs/pages/streams/storage, reduced polling, hidden/offline read suspension and honest duration limits. | Sustained hosted load, maximum-media memory, latency, query plans/egress and Web Vitals are unmeasured. |
| 13. Backup/data protection | Authenticated encrypted artifact/staged restore and real synthetic DB/object recovery. | No verified production export, offsite copy or full Auth/Storage/config restore/RPO/RTO. |
| 14. Automated tests | Fresh 787 unit/database, 84 browser, nine shutdown proofs, six real PostgreSQL checks and both builds. | Real phone/background GPS, live email/provider/Storage and deployed authorization remain manual/integration checks. |
| 15. Disaster simulation | 100 retained/recovered sources, replay/conflict, independent roles, faults, human corrections/resolution and accurate audit reconciliation. | Synthetic sequential/fake-provider scenario, not hosted throughput or live AI accuracy. |
| 16. Final assessment | This completed local evidence report distinguishes fixes, passes, holds and remaining severity risks. | Unrestricted production readiness is not established. |

## Database hold and deployment state

These are the six source migrations prepared for the hardening work:

| Source file | Last observed hosted state |
| --- | --- |
| 20261212071731_media_duration_contract.sql | Applied earlier as 20261212084529 / media_duration_contract. |
| 20261212071756_media_storage_reservations.sql | Applied earlier as 20261212084534 / media_storage_reservations. |
| 20261212071757_private_report_sources.sql | Applied earlier as 20261212084538 / private_report_sources. |
| 20261212071918_operational_readiness.sql | Applied earlier as 20261212084542 / operational_readiness. |
| 20261212071922_review_queue_reliability.sql | **Unchanged and unapplied; user hold.** SHA-256 74080d27bbfbe4251356df9d61780a75c4163f2522bd980762bf8160446df5c3. |
| 20261212081809_protect_incident_retention.sql | **Unchanged and unapplied; user hold.** SHA-256 b6c74942326e4377913681db1a64555ab7c9e32cf060d41da784e4f403ef4e46. |

The two pending files require the revisions/acceptance described in the [migration safety audit](MIGRATION-SAFETY-AUDIT-2026-12-12.md): explicit settings ACLs/singleton update, legacy resource-API compatibility, note normalization, retention-policy scope and synchronous audit/locking behavior. No SQL edit was made during the resumed local fixes. Existing privileged direct incident deletion/truncate paths are not comprehensively protected by the proposed profile-only retention guard.

Older hosted history is incomplete relative to the source directory. Do not blindly replay migrations or reset a populated database. Connector-recorded versions differ from the four local filenames above; catalog/history reconciliation must be deliberate.

The last observed website deployment remains 6b9d85ab-d1e2-4bb6-8728-619461a66d04, and worker 6d4e3716-3f2c-4a84-9cad-ceddff4154af. **This local build was not deployed.** No Git commit/push/PR was made. No new hosted fixture/account/model/media test was run during this resume. The previously prepared hosted smoke helpers remain unexecuted for this release.

The last recorded AI counter was 18 of the approved 25 cumulative reservations; this is a dated observation, not a newly checked balance. Verification made no live model calls and did not reset/increase that ceiling. Brevo SMTP IP blocking and its single approved IP were not changed.

## Remaining risks by severity

| Severity | Remaining issue | Required evidence/action |
| --- | --- | --- |
| High | New production activation is held. Two migration safety decisions, remote Linux builds, fresh deployed auth/negative permissions/Storage/Realtime/worker readiness and rollback proof remain incomplete. | Review proposed SQL revisions and recovery first; obtain explicit execution/deployment approval. Do not activate the new website without its required functions. |
| High | No verified offsite backup or full production restore. The user chose local preparation and supplied no destination. | Assign backup/key ownership and destination; capture a consistent encrypted DB/Auth/config/object recovery set; prove an isolated restore. Proposed 24-hour RPO/four-hour RTO are unmeasured targets. |
| High | Live multilingual critical-miss accuracy and sustained hosted capacity are unmeasured; the 25-total budget is small. | Independently adjudicate model behavior and measure load under an approved budget. Preserve intake/manual review and do not raise/reset limits automatically. |
| Medium | Proposed profile retention does not prevent every privileged incident/report delete or truncate. Historical masked/trimmed originals and absent before-values cannot be reconstructed. | Define a full retention/privilege policy and preserve existing evidence; no generic purge or historical-original reconstruction. |
| Medium | Real physical-device GPS/permissions, locked/background behavior, fresh email delivery and optional notification transport are not established by emulation/local fixtures. | Test actual devices/integrations after the approved rollout. Web live sharing requires a visible page; do not promise native delivery-app background tracking. |
| Medium | Hosted resumable upload/cancellation behavior, physical GC of unfinished TUS uploads and largest-media memory are unverified. Ambiguous cancelled reservations remain charged intentionally. | Run bounded approved hosted checks and inspect actual charges/object cleanup; preserve accepted media and show held capacity honestly. |
| Medium | Full source hydration/search/live paging and per-process gates have finite scale limits under trial quotas. | Measure bytes, query plans, latency, memory and five simultaneous hosted operators before assigning capacity. |
| Medium | Existing intentional security-definer advisories require function-specific review; leaked-password protection was unavailable under the approved free tier. | Recheck actual grants/policies/advisors before rollout; no paid upgrade or blind global grant revocation is authorized. |
| Low / optional | Personal WhatsApp automatic ingestion, configured SMS/push delivery, additional interface localization and broader tuning are separate integration/enhancement work. | Keep unconfigured capabilities disabled/unknown. Manual bulk intake remains available; do not invent an automatic personal-inbox integration. |

## Configuration and next steps

Retain the existing two-service free/trial deployment and approved concurrency/budget settings. Use Linux amd64 for the current FFmpeg/ffprobe dependencies. Keep service-role/model/VAPID credentials server-side; only project publishable configuration belongs in NEXT_PUBLIC variables. APP_ORIGIN, browser site URL and exact Auth callbacks must match the approved HTTPS domain. The worker must receive an explicit valid 1–25 cumulative limit; invalid/missing/above-limit values disable paid processing. No new hosting/model expenditure or account/security-policy change is authorized by this report.

The next approval should cover concrete reviewed SQL revisions and a real pre-change recovery rehearsal. Preserve the two old function definitions/ACLs, existing account/incident/evidence IDs and migration history. Rehearse rollback on an isolated restore; do not erase audit/configuration data or remove retention protection just to undo unrelated UI work. Then apply only approved units, deploy the web/worker images and run fresh hosted authentication, private-source, location, Storage and readiness checks with exact synthetic cleanup. Keep the 25-call ceiling and do not send real emergency messages.

**Assessment:** the known local location and Chrome shutdown defects are resolved and the executed local checks are green. SAHAY is a hardened local release candidate with a deliberately held production rollout. It is not certified for unrestricted disaster operations while the High recovery, capacity/model-acceptance and production-activation gates remain.
