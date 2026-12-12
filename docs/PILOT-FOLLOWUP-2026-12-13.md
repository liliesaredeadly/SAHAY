# Pilot follow-up — initial findings, 13 December 2026

Baseline: testing branch `ee36edb`; main/deployment/migrations remain paused, and the shared AI allowance stays at 25. These findings precede follow-up application repairs.

1. **Medium, location status:** An already loaded victim location share can continue displaying “Live location shared” after expiry while its panel is collapsed. The panel-only clock stops advancing. A synthetic jsdom probe reproduced it without a provider call or live GPS. Server consent expiry enforcement is not shown bypassed; the displayed status is wrong.
2. **Medium, evaluation integrity:** Actual benchmark metrics still group S0 and S1 into one Critical tier, so an S0→S1 downgrade can have zero critical-miss rate. Unknown-to-Unknown facts can also dominate aggregate field agreement. The previous offline baseline diagnostic exposes these limitations, but actual benchmark output needs separate positive-fact recall and immediate-priority miss metrics, with denominators and honest unmeasured values.
3. **High, recovery evidence:** Existing encrypted-file/PGlite restore tests do not demonstrate a native PostgreSQL dump/encrypt/restore into a separate PostgreSQL cluster, reconcile stored media bytes against database references, or independently recheck restored account isolation. A synthetic-only native restore drill is proposed; this will not certify production backups or offsite recovery.
4. **Unresolved, Windows server exit:** The unchanged current Windows login hydration journey passed 1/1 with owned processes drained. Prior premature native exits remain unexplained. Full profiles are being rechecked; no speculative framework/runner patch is justified by one passing run.

Android participation is available for physical-device checks. Mocks cannot certify background delivery, navigation/ETA or a phone's GPS. Any device check must identify which deployed source version it tests; a paused local candidate must not be described as tested on the live site.

No live model benchmark is run, no real source reports are exported, and no existing incident data is deleted by this follow-up.

## Repairs and local verification before CI

- The collapsed location-share badge now schedules its own expiry update, independent of whether the controls are open. The regression failed before the fix; the nine-file location suite passed 99 tests afterward. It does not collect GPS, revoke consent or change server permissions.
- Benchmark measurement method `2.0.0` adds reported-fact recall with a known-fact denominator and immediate-priority misses with an S0/U0 denominator. An S0→S1 downgrade remains a Critical-tier match but is now explicitly counted as an immediate miss. Empty cohorts remain unmeasured. Historical evaluation records do not acquire invented values. Incoherent urgency labels without a corresponding labelled need are rejected before model attempts.
- The synthetic native recovery command and separate CI workflow are implemented with distinct fresh PostgreSQL17 clusters, explicit opt-in, restricted fixture endpoints, complete encrypted dump/object manifests, and fail-closed inventory checks. The local four-file backup suite passed 31 tests, including the multi-account/retention/lease fixture assertions; this is not yet a native `pg_dump`/`pg_restore` result.
- Combined local follow-up checks passed **202/202 tests across 23 files** (77.22 seconds), TypeScript/route generation and the production build (exit 0). No existing assertion was weakened. Matching native PostgreSQL client tools are unavailable locally, so native restore evidence must come from the new CI job.

## Windows shutdown evidence

The unchanged `ee36edb` production build passed the isolated login hydration check and then **42 desktop + 42 mobile browser journeys** under normal Windows permissions. Both Job objects drained to zero active processes; both runners, browsers and servers exited. Server termination occurred only during explicit owned-handle cleanup. No user Chrome process was selected or killed.

The prior premature native exit was not reproduced. No speculative runner/framework patch was made and no root cause is claimed. A freshly built follow-up candidate still requires its own final checks; the earlier build's result is not substituted for them.

## Read-only hosted checkpoint

The Supabase connector returned `ACTIVE_HEALTHY`. A metadata/counter-only SQL query found **34 public tables, all with RLS enabled**, and **22 lifetime AI reservations out of the unchanged 25-call allowance**. These are point-in-time observations, not proof of every policy or continuous availability. Three calls remained at that reading; none was spent on this follow-up. No DDL, provider request, citizen-data export or hosted mutation was performed.

The native workflow's actual result is pending at this commit checkpoint. Main/release/migrations remain paused; only the approved testing branch is eligible for publishing. Physical Android checks are prepared in [the Android checklist](ANDROID-LOCATION-CHECKLIST.md) and remain pending because no USB connection or approved candidate preview is available. Production/offsite recovery and representative responder-adjudicated AI accuracy remain separate open gates.

## Native reconciliation diagnosis

The first native rehearsal reached reconciliation but failed strict equality. A second diagnostic run preserved that failure and identified exactly twelve table raw-ACL representation differences, with no missing/extra objects. All row digests, policies, roles, functions and sequences matched. The fully expanded permission sets matched on all twelve tables, eight privileges each. This is evidence of equivalent default/explicit ACL storage, not proof of lost data or broader access.

The comparison now strictly checks canonical grants and explicit table/function owners, including column-specific grants used by weather settings. Raw ACLs remain available for bounded diagnostics. Missing/null canonical fields, duplicate/malformed privileges and actual grant/owner/RLS/policy/row/sequence changes fail regression tests. Empty SQL ACL arrays are handled explicitly without inventing default grants. The final local recovery focus passed **58/58 tests across three files** and TypeScript passed. A fresh native rehearsal must still complete, including restored access and lease checks; these local tests are not substituted for it.
