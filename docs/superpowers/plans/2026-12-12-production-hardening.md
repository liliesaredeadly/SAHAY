# SAHAY Production Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Correct verified audit gaps while preserving SAHAY's existing architecture, evidence and human decision authority.

**Architecture:** Keep Next/Supabase/private Storage/Realtime and the durable worker. Use additive migrations, existing role guards and strict domain schemas. Keep masked operational/model views alongside restricted immutable exact evidence; use synthetic isolated fixtures for failure and load tests.

**Tech Stack:** Next16.5, React19, TypeScript, Supabase/Postgres, Node22, Vitest/PGlite/Playwright/FFmpeg.

**Spec:** [Initial audit and user requirements](../../PRODUCTION-AUDIT-2026-12-12.md).

## Global Constraints

- Work on existing checkout and preserve previous changes; no commit/push/PR.
- Free/trial hosting only;25 cumulative AI calls,18 already reserved. Tests use offline fake transports.
- Preserve incoming source and accepted media; no destructive migration/reset or autonomous dispatch.
- Never expose keys, raw citizen content, private GPS or provider payloads in logs/exports/bundles.
- Read relevant installed Next guides and Supabase docs; new CLI-generated migrations only.
- Pilot test target:5 operators,100-report synthetic burst,200reports/hour simulated. Do not claim hosted capacity from local tests.

## Review Focus

- Changed-source replay must retain the unsent draft and never return a misleading successful receipt.
- An upload cancellation racing direct storage upload must remain bounded until cleanup is verified.
- Account changes/reconnects and delayed page responses must never reintroduce prior-account data.
- Uncertain current danger alongside drill/negation/multiple locations must remain human-visible.
- Interrupted backup/restore and failed remote acknowledgements must fail safely without losing originals.

### Task1: Security and evidence admission

**Files:** `domains/reporting/{intake,offline-store,offline-sync,offline-capture}.ts`, `domains/delivery/{server,packet}.ts`, `services/{worker,relay-queue}.ts`, `domains/media/assets.ts`, new private-source/storage migration and tests; root owns `apps/api/src/app.ts` stream limits.

**Interfaces:** Existing submit/register/cancel RPC signatures retained or expanded compatibly; ordinary feeds remain masked. Private exact-source access is explicit, role-checked and audited. Add a trusted cancelled-object cleanup service with durable reservation semantics; do not edit applied migrations.

- [ ] Write/run failing synthetic raw-roundtrip, changed-payload replay, cross-owner/field-viewer, cancellation/quota/cleanup and SSE admission tests.
- [ ] Implement additive private immutable evidence and atomic admission; preserve old receipt behavior only for valid equivalent transport retries; explicit conflict for unsaved changes.
- [ ] Bound registration storage and queue cleanup; maintain charge until confirmed deletion; accepted evidence remains.
- [ ] Run targeted real SQL/RLS and legacy HTTP tests; inspect exact diff. No commit.

### Task2: AI and media correctness

**Files:** `domains/intelligence/{source-facts,pipeline,policies}.ts`, `packages/core/src/provider.ts`, `domains/media/{processing,transcribe}.ts`, `scripts/evaluate.ts`, `apps/{api/src/store,worker/src/worker}.ts`, separate duration migration, multilingual/fault/media tests.

**Interfaces:** Existing provider interface and structured output remain; response reader returns validated bounded JSON or typed error. Evaluation defaults to no network; explicit live calls consume shared reservation. Preserve modern lease/human-decision fences.

- [ ] Write/run current-danger-plus-drill, negation, multi-incident, malformed/chunked/timeout/rate-limit and expired-lease regressions; record red results.
- [ ] Implement conservative clause grounding, explicit ambiguity review, bounded responses, metered opt-in evaluation, source-relative duplicate paging and legacy lease fencing.
- [ ] Align honest duration tolerances across processor/client/SQL and run real generated boundary clips through the actual RPC; no metadata clamping.
- [ ] Run multilingual invariant tests with synthetic labelled transports. Record this as policy/fault validation, never live semantic accuracy. No commit.

### Task3: Query and dashboard reliability

**Files:** `domains/review/{incidents,queue}.ts`, incident API routes, `components/{workspace-provider,dashboard,history,map-page,incident-detail,resource-inventory,incident-map,media-attachment}.tsx`, `hooks/{api,use-realtime,incident-feed}.ts`, `types/domain.ts`, additive queue/escalation RPC migration, tests.

**Interfaces:** Validated query applied before100-row keyset pagination; query IDs then hydrate complete needs under RLS. Separate map query and bounded ID revalidation. Paginated audit and authenticated CSV export use existing operator guards; escalation config is administrator-only and audited.

- [ ] Write/run regressions for201+ rows, page-two changes, stale/reconnected data, concurrent filter/account changes,101+ audit actions, failed image playback and version conflicts.
- [ ] Implement scoped queries/updates/deadlines and preserve anchored review/new-arrival buffering. Add explicit completeness and connectivity states.
- [ ] Add safe export excluding private evidence/GPS/media URLs, formula escaping and audit record; add configurable age flags only, no automatic dispatch.
- [ ] Add installed Next16.5 recovery boundaries and truthful outage states; focused component/browser verification. No commit.

### Task4: Operations, backup and integration

**Files:** `domains/operations/status.ts`, `/api/system`, `components/system-status.tsx`, `services/worker.ts` after Task1 ownership handoff, privacy-safe log modules, new backup/local-restore and simulation tools/tests, deployment/runbook/final reports.

**Interfaces:** Worker pulse reports effective cap/configuration and observed stages; unknown service checks remain unknown. Local backup tooling requires explicit local input/destination/key, authenticates encrypted artifacts and never restores into production. Synthetic simulation uses dedicated local DB only.

- [ ] Add meaningful tests for budget exhaustion/unknown health/backlog/failure codes and backup tamper/interruption/recovery.
- [ ] Implement bounded actual observations and privacy-safe counters; prepare encrypted backup/runbook and synthetic local restore. Record offsite setup as unresolved.
- [ ] Run full tests/typecheck/build, isolated PostgreSQL concurrent authority tests,100-report multilingual burst with provider/database interruptions and operator corrections/resolution; reconcile input/receipt/report/audit counts.
- [ ] Run desktop/mobile browser suites with owned Chrome shutdown verification and public routes/assets/secret-absence checks.
- [ ] Review/apply additive SQL with catalog verification, deploy existing free/trial web/worker, run guarded independent-account auth/location tests and exact fixture cleanup. Do not use blind migration push.
- [ ] Publish final readiness report with executed/pass/fail/manual results, remaining graded risks and truthful pilot/unrestricted-release assessment. No commit/push.

## Review and scope check

The four tasks are independently testable subsystem changes; dependencies are security→evidence→AI→deployment/dashboard→operations→full verification. Parallel workers own disjoint files/migrations and notify root before shared-file edits. Migration filenames are allocated by the CLI and applied only after integration tests. Low-priority packaging/dependency optimizations require measurement; do not replace working libraries or add external monitoring accounts without configured destinations. All requested phases are covered by an implementation task or a named live/manual operational gate in the audit.
