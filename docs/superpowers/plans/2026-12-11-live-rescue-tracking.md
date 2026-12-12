# Live Rescue Tracking Implementation Plan

> For agentic workers: use superpowers:subagent-driven-development. The user delegated decisions and implementation; continue autonomously through review, checks and the already authorized deployment.

**Goal:** Both victim and assigned rescuer can explicitly share private, fresh phone GPS with delivery-style tracking controls.
**Architecture:** Guarded Supabase assignment/session/grant RPCs, typed client adapter, foreground GPS controller, readonly Leaflet map, citizen/staff/responder views.
**Tech Stack:** Existing Next16.5 / React19 / Supabase Postgres / Leaflet / Vitest/PGlite / Playwright.
**Spec:** `docs/superpowers/specs/2026-12-11-live-rescue-tracking-design.md` (binding contract).

## Global Constraints

- Preserve all existing working-tree changes and production auth/map fixes. No Git commit/push, role escalation, paid services, AI calls, real-device GPS or secret output.
- Read installed Next docs before Next code. Create migration through Supabase CLI. No remote DDL until local verification and review pass.
- Existing 010 shares retain their audience; new responder access requires an exact-session grant. Keep all closure/relink/stop fences.
- Assigned responder may publish only own GPS for own assignment; separate assignment, status and GPS versions.
- Poll only expanded visible panels; exact points clear on failed read/offline/account changes. Never invent ETA, routes or background movement.

## Review Focus

1. Reassign during an upload: old assigned user cannot publish/read, old grant invalidated (Task1 DB, Task2 controller).
2. Victim Start/Stop/grant racing: only exact acknowledged GPS session is shared, no late grant can restore access (Task1 DB, Task3 UI).
3. Offline Stop before first fix ACK: watcher stops immediately, tombstone retries under correct owner only (Task1 DB, Task2 hook).
4. Hidden tab/auth change while callback pending: no new upload, no old coordinates remain (Task2 tests, Task4 integration).
5. Many receipts/map failures/mobile: one expanded map and polling set; explicit provider load, readable unavailable state and preserved pan (Task3 UI, Task4 E2E).

### Task1: Database and shared types

Files: create CLI-generated `supabase/migrations/*_live_rescue_tracking.sql`, `types/rescue-tracking.ts`, `tests/rescue-tracking.test.ts`; modify test bootstrap only for email_confirmed_at if needed.

Produces exact types/RPCs in the spec. Tests run with all migrations through the generated file, exercise every role/assignment/grant/session fence and old manual/closure compatibility. Start with failing PGlite tests, implement minimal private tables/functions/triggers, rerun `npx vitest run tests/rescue-tracking.test.ts tests/responder-locations.test.ts tests/report-locations.test.ts`. Capture red/green evidence. No remote changes or commits.

### Task2: Typed adapter and GPS controller

Files: create `components/rescue-tracking-data.ts`, `hooks/use-rescue-gps.ts`, tests for each. Consumes Task1 shared types and exact RPC parameters; produces adapter and useRescueGps/RescueLocationRevocations interfaces in spec. No shared UI edits.

Write failing tests for RPC mapping/validation, safe errors, assignment sequence fences, permission denial, fixed expiry, visibility/offline/auth switch, immediate Stop and late callbacks, coordinate-free retry persistence. Implement synthetic demo mode with no real GPS request. Run the focused tests and TypeScript check. No remote changes or commits.

### Task3: Tracking UI and readonly map

Files: create `components/rescue-tracking.tsx`, `components/rescue-tracking-map.tsx`, `components/rescue-tracking.css`, component tests. Consumes Task1 types and Task2 adapter/hook contract; exports the three UI components in spec. Avoid editing citizen/staff/demo route integration files owned by Task4.

Write tests first: denied/failed read clears exact points; explicit named-team grant; stale session cannot grant; one active panel; status drafts unaffected by GPS updates; visible-only polling; map provider load consent, freshness thresholds and failure/retry. Implement map accuracy markers, honest age/status, manual fallback indication, follow/recenter and reduced motion. Scope SVG correction inside new CSS. Run focused component tests. No real GPS, paid APIs or commits.

### Task4: Integration, independent review and deployment

Files: root edits citizen-workspace, incident-detail/responder-location, demo-workspace, creates app/rescue/page.tsx and layout as needed, E2E `tests/e2e/live-rescue-tracking.spec.ts`, updates deployment/verification docs.

Read installed routing/lazy-loading docs. Add signed-in `/rescue` using requireProfile and reportsOnly WorkspaceProvider, link from citizen/control-room shells. Citizen maintains one expanded tracking receipt. Show assignment editor beside staff source review, manual fallback only unassigned. Wire revoked-stop retry and signout/auth teardown. Demo has synthetic responder tasks and no real geolocation request.

Write E2E fixtures proving both actors' start/stop and explicit victim grant, stale/offline hiding, mobile map controls and existing manual behavior. Run full unit/database suite, production build, relevant desktop then mobile E2E separately. Obtain independent spec/security/concurrency code review and fix findings. Apply reviewed new migration through connector, deploy web to existing Railway service within approved credits, monitor SUCCESS. Worker deploy only if code changes; service cleanup RPC extension does not need it. Verify live private RPCs with scoped synthetic fixtures and cleanup, production smoke and actual map. Record concrete evidence and remaining browser limitations. Do not claim completion before required checks pass.

## Execution rulings

User “Decide and build it” authorizes routine design/execution choices; no new planning approval gate. Existing dirty codex/sahay-app branch contains all prior launch fixes: continue there, preserve them, and use file ownership to isolate parallel work. No new worktree/commit would safely isolate this uncommitted baseline. Fresh implementers and independent review inspect this scoped task only.
