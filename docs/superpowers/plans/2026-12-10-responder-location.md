# Responder location implementation plan

> **For agentic workers:** Use superpowers:subagent-driven-development or superpowers:executing-plans to implement the tasks below. The user selected “Decide and build it”; no further design check-in is requested.

**Goal:** Let control-room staff share a responding team's position privately with a report's owner.

**Architecture:** A private Supabase sidecar and RPCs enforce authorization and expiry. A typed client adapter supports those RPCs and isolated in-memory demo state. Existing report review and citizen receipt views host the controls.

**Tech Stack:** Existing Next.js 16.5, React, Supabase/Postgres, Leaflet, Vitest/PGlite, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-responder-location-design.md`.

## Global Constraints

- Preserve all preexisting uncommitted work in the current `codex/sahay-app` checkout; no commit, push, or cloud schema changes as part of local implementation.
- Read installed Next documentation before code; reuse current styles and dependencies.
- Manual, explicitly confirmed control-room updates; exact 30-minute server expiry; no fabricated live tracking or ETA.
- Original report owner and operator/admin reads; operator/admin writes; private coordinates never enter feeds, public state, persistent browser storage, or audit notes.
- Closure/relink/stop invalidates old positions and versions; reopening does not revive them.
- Tests run with normal local permissions. This 8 GB machine runs heavy checks serially; cap build with `CIRCLE_NODE_TOTAL=2` and `NODE_OPTIONS=--max-old-space-size=1536`.

## Review Focus

- Cross-account reads and citizen/field-viewer writes must fail in real SQL tests.
- A delayed save after stop or concurrent edit must fail without resurrecting a point.
- Closing and reopening or relinking a report must not restore old coordinates.
- Expired, failed, and offline reads must not present a position as current.
- Map/tile failure must leave valid coordinate entry available; responder picker must never use control-room GPS.

### Task 1: Database authorization and lifecycle

Files: create migration 013 and `tests/responder-locations.test.ts` only. Implements the exact RPC contract in the spec.

- [x] Add failing PGlite tests for owner/reviewer reads, operator/admin publish/stop, other users and direct-table denial, confirmation/coordinate validation, version conflicts, 30-minute expiry, closure/reopen/relink and cleanup.
- [x] Run the focused test first and observe the missing feature fail.
- [x] Add the private table, RPCs, lifecycle invalidation and service cleanup.
- [x] Run the focused tests; report evidence and changed paths for review.

### Task 2: Shared adapter and demo semantics

Files: create `components/responder-location-data.ts` and `tests/responder-location-data.test.ts`; modify only the existing location-cleanup block in `services/worker.ts` and the relevant README setup paragraphs.

- [x] Add failing behavior tests for publish/read/update/stop, cross-version fences, expiry and demo close/reopen without browser persistence.
- [x] Implement the exact typed adapter exports in the spec, including friendly missing-migration handling.
- [x] Include service cleanup in the existing periodic cleanup job and document migration 013.
- [x] Run focused adapter tests and inspect the patch.

### Task 3: Staff and citizen UI

Files: create `components/responder-location.tsx`, its CSS and focused component tests; modify `components/incident-detail.tsx`, `components/citizen-workspace.tsx`, `components/incident-pin-map.tsx`; add `tests/e2e/responder-location.spec.ts`.

- [x] Add failing tests proving confirmed publish, viewer-only controls, required confirmation, expiry/read failures and stop.
- [x] Implement `ResponderLocationEditor` and `ResponderLocationView` using Task 2 exports and the spec's exact props.
- [x] Mount them in original-source review and citizen receipts; add responder-specific manual map selection without changing existing incident/area behavior.
- [x] Add a synthetic browser handoff: submit fictional citizen report, publish team pin in control room, view on citizen receipt, update/stop, and verify removal.
- [x] Run focused UI tests; leave heavy E2E execution to root after the final build.

### Task 4: Review and release locally

- [x] Independent read-only review of each task and combined authorization/lifecycle boundaries; fix material findings.
- [x] Run the full unit suite once with one worker; run the production build with one build worker.
- [x] Restart only this project's verified local server with the existing Windows trusted CA bundle; run the new browser flows on desktop/mobile plus relevant existing location/receipt flows.
- [x] Verify health/assets and report exactly what works and whether cloud migration remains necessary.
