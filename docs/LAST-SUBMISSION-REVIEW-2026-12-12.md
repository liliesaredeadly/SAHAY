# Last-submission review — 12 December 2026

Initial finding recorded before changing the application:

| Priority | Finding | Evidence and bounded fix |
| --- | --- | --- |
| Medium | Rain bulletins retain data when their owner, state, district or language props change without remounting. If the next scope has no usable cache and its request fails, the previous scope's warnings can remain visible. | `components/rain-bulletins.tsx` only replaces cached data on a cache hit. The main citizen banner already remounts by the complete scope; the modal preview key omits the owner. Make the component itself reset by its complete scope, preserving same-scope refresh/cache behavior and existing aborted-request guards. |

Verification will use synthetic component fixtures: change each scope dimension, fail the replacement request, exercise matching and invalid caches, and resolve an obsolete request after switching. These checks do not contact a weather provider or alter a hosted service. No deployment, migration or Git operation is included.

## Bulletin fix and observed verification

The bulletin component now gives its internal state a complete owner/state/district/language/demo identity. Changing that identity immediately resets warnings and aborts the old request. A same-scope refresh retains its matching cached bulletin during an outage.

Before the fix, the focused eight-test suite produced six expected stale-warning failures and two passes. After the fix, `node node_modules/vitest/vitest.mjs run components/rain-bulletins.test.tsx` passed **8/8** in **21.45 seconds**. These are local React component regressions with synthetic request responses, not hosted weather-service or physical-device checks.

## Additional review findings and candidate changes

| Priority | Finding | Candidate change |
| --- | --- | --- |
| Medium | Clean GitHub CI skipped all eight auth-form hydration checks because it had no public Supabase configuration. | Build and run the browser job with explicitly fake public fixtures on the reserved `.invalid` domain. Missing configuration now fails in CI; non-origin browser traffic remains blocked. These checks exercise local form hydration, not successful hosted authentication. |
| Medium | Direct auth-form behavior coverage did not exercise busy/error recovery, password-recovery callback construction or mismatched reset prevention. | Add three independent behavioral scenarios with a mocked SDK/router and a zero-network assertion. The focused suite passed **3/3**, exit 0, in **25.60 seconds**. |
| Medium | README and architecture privacy text incorrectly claimed unredacted sources were not retained. | Describe the existing private immutable exact-source layer, masked operational/model copies and audited authorized reads. No storage or retention policy changes. |
| Low | README and verification/testing guidance described private repository visibility and an obsolete production hold. | Correct current public visibility and link the later approved Vercel/SQL release while preserving historical checkpoint scope. Cloud Run remains incomplete. |

## Candidate verification status

The isolated candidate contains tracked source plus the new tests and this review, excludes private dotenv files, and uses an existing local dependency junction. No live provider/account, hosted database, migration, deployment or submission action was part of the local rehearsal. A stronger local verification result does not guarantee a particular automated submission score.

| Check | Observed result |
| --- | --- |
| Complete clean-source unit/database suite | **837/837 tests, 125/125 files, exit 0**, 379.37 seconds. Includes the new 11 behavioral regressions. |
| Clean production build and TypeScript | **Passed, exit 0**, with explicitly fake public Supabase configuration and no private dotenv files. |
| Direct built-server HTTP diagnostic | Health, login and registration returned **HTTP 200**. Cold health took 6.627 seconds; its next request took 26 ms. This is a local observation, not a latency guarantee. |
| Local browser suite | **Not passed.** Attempts stopped before completion because the Next server exited before readiness or during navigation. A mobile login navigation also timed out. Server-exit logging now records the observed code (0) and signal (null); the cause remains unresolved. These are not recorded as successful browser checks. |
| Process containment | Completed attempts reported **zero remaining owned Job processes**. The separately managed diagnostic was deliberately stopped and also drained to zero. |
| Review | Independent read-only review found no blocker in the scoped application/test changes. It does not replace executed browser checks. |

The first browser rerun also exposed npm PowerShell-shim argument loss: `--output` was dropped and its value became a file filter. Focused Windows commands now use `node scripts/test-e2e.mjs` so arguments reach the existing owned-process wrapper. Original failure logs/artifacts are retained locally under ignored `.data/`.

On **13 December 2026**, the user approved pushing this candidate only to `quality/testing-improvements` for the existing Linux GitHub Actions checks. This does not authorize updating `main`, deploying, running migrations or resubmitting. Linux CI results remain pending at this checkpoint; a dated follow-up must record actual results before any pass claim.
