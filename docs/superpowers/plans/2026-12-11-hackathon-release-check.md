# Hackathon Release Check Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Repair reproducible defects and produce a verified, accurately described hackathon release without expanding feature scope.

**Architecture:** Preserve the existing Next.js website, Supabase data/auth and separate Railway worker. Reuse established UI flows; make only evidence-backed fixes. Existing modified/untracked work remains in place.

**Tech Stack:** Next.js 16.5, React, TypeScript, Supabase, Node 22, Vitest, Playwright and Railway Docker services.

**Spec:** [Hackathon release decision](../../HACKATHON-READINESS.md)

## Global Constraints

- Free/trial hosting only; no paid upgrade or new paid service.
- Keep AI_MAX_CALLS=25, worker concurrency 1 and existing role/privacy safeguards.
- No credentials or local data in source, logs, screenshots or public submission files.
- No browser actions while the user's Brevo takeover remains pending.
- Read installed Next.js documentation before relevant code changes; preserve uncommitted work and avoid framework/dependency upgrades.

## Review Focus

- Staff-only comparison actions remain inaccessible to read-only roles.
- Restricted filesystem/loopback fixtures are diagnosed with matching permissions, without deleting tests or weakening protections.
- Synthetic demo behavior stays clearly separate from actual model processing.
- Email confirmation, report ownership and worker completion are tested independently of an HTTP healthcheck.
- Budget exhaustion and media limits remain visible operational constraints.

### Task 1: Correct release documentation

**Files:** README.md, docs/VERIFICATION.md, docs/ADVANCED-MVP.md, docs/HACKATHON-READINESS.md.

- [x] Reconcile deployment, migrations and dated verification claims.
- [x] Add direct judge links and mark unverified integrations honestly.
- [x] Verify Markdown paths and run git diff --check.

### Task 2: Fix dedicated incident comparison

**Files:** components/detail-page.tsx, components/dashboard.tsx, components/workspace-provider.tsx and focused component/provider regression tests; reuse the existing comparison UI.

- [x] Demonstrate the missing operator comparison action with a failing test.
- [x] Wire the established comparison flow with the smallest change.
- [x] Verify comparison opening/closing and read-only-role behavior.
- [x] Apply the authoritative server duplicate-link acknowledgment to the signed-in feed, fencing delayed pre-link responses by version; verify both demo and hosted HTTP paths with mocked requests.
- [x] Close the dashboard comparison once linking succeeds, preserving the readonly source and canonical link.

### Task 3: Recheck release behavior

**Checks:** npm run typecheck; npm test; npm run build; meaningful browser checks for changed comparison behavior and the core workflow.

- [x] Run the complete unit/database suite with required local fixture permissions and diagnose every actual failure: 509 tests/61 files passed, including safe diagnostic privacy cases.
- [x] Run production build and inspect the output.
- [x] Check the deployed worker, public pages, assets and unsigned authenticated-page boundaries. All 68 browser checks passed using synthetic/local fixtures.
- [x] Rehearse the two-role hosted report/image/AI/review/receipt/location flow; switching the one worker to Singapore resolved tested Meta HTTP 404. All rehearsal checks and exact cleanup passed; 18/25 reservations used.
- [x] Verify that custom SMTP configuration and password were saved.
- [x] Correct SMTP username and explicitly authorize only observed Supabase IP `52.74.233.181`, retaining SMTP IP blocking and AI ceiling25.
- [x] Reproduce and fix the callback's internal-container redirect using configured APP_ORIGIN, test both callback paths and deploy the repair.
- [x] Verify actual public confirmation and recovery email delivery, both hosted callbacks, citizen access, password login/replacement and exact temporary-account cleanup; no AI calls.
- [x] Deploy the reviewed application patch and repeat its public hosted smoke check.

### Task 4: Record submission readiness

- [x] Record exact final test counts, remaining integration limitations and working URLs.
- [x] Prepare an accurate short presentation script; do not invent source/video URLs.
- [ ] Publish source/recording only under the intended authorized account and submission requirements.
