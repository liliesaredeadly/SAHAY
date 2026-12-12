# Approved SQL sources and archived held originals

The user approved the exact SQL bytes of units **01–03** on 2026-12-12 for a limited public beta, acknowledging the remaining backup/recovery gap. These three units are now recorded as successfully applied in hosted history at the versions below. Unit **04 remains deferred**. No hosted restore has been verified. Execution and integrity checkpoints are recorded separately by the release coordinator.

The three CLI-generated canonical migration files below were renamed to match the actual hosted versions; their bytes remain identical to their approved proposal counterparts. The two older held drafts were copied to `originals/`, checked against their frozen SHA-256 identities, and only then removed from active `supabase/migrations`. They must never be replayed alongside the approved replacements. The SQL files retain their original historical review comments so their approved bytes remain unchanged; this README records the current approval and application state.

| Canonical active migration aligned to hosted history | Exact approved source |
| --- | --- |
| `20261212121720_approved_protect_incident_retention.sql` | `02_protect_incident_retention.sql` |
| `20261212121735_approved_review_queue_reliability.sql` | `01_review_queue_reliability.sql` |
| `20261212121752_approved_staff_state_audit.sql` | `03_staff_state_audit.sql` |

## Independent units and approval boundaries

| File | Proposed behavior | Approval boundary |
| --- | --- | --- |
| `02_protect_incident_retention.sql` | The original profile-deletion guard, separated from snapshot logging. | Approved exact bytes; canonical first so protection remains independent. |
| `01_review_queue_reliability.sql` | Additive queue/page/settings RPCs and bounded, normalized capacity audit writing. | Approved exact bytes; replaces only the existing capacity-writing function. |
| `03_staff_state_audit.sql` | Staff before/after incident and need snapshots. | Approved exact bytes; separate transaction from retention protection. |
| `04_review_audit_indexes.sql` | Optional concurrent audit indexes. | Deferred; no active migration file or execution approval. |

Units 01–03 each retain the 3-second lock timeout, 30-second statement timeout and transaction boundary. These are per-lock/per-statement bounds, not an overall rollout deadline. No proposal contains data-erasing DML, an object-removal statement, or a purge RPC. The retention unit defines a `BEFORE DELETE` trigger; it does not issue a deletion.

## Changes from the held definitions

The new settings table explicitly revokes all table privileges from `PUBLIC`, `anon`, `authenticated` and `service_role`, then grants only `SELECT` to `authenticated`. Its existing row policy limits returned settings to operator, administrator and field-viewer profiles. This also removes inherited `TRUNCATE` and `TRIGGER` rights rather than relying on RLS to cover them. New queue RPCs similarly revoke application/default execution grants, then grant authenticated execution; their internal authorization and underlying RLS still apply. Owners and privileged database administrators retain their normal authority.

The administrator settings writer locks `WHERE singleton IS TRUE`, requires `FOUND`, updates that same predicate, and requires `FOUND` again. A missing seed raises `REVIEW_WAITING_SETTINGS_MISSING`, with no success response or audit entry. An administrator recovery procedure for a missing settings row would require separate review; this proposal does not silently recreate one.

`incident_resource_plan(uuid)` is deliberately not redefined. Its existing signature, `SECURITY DEFINER` mode, operator check, owner, ACLs, complete resource/reservation arrays and original return shape remain unchanged. New clients can use the separate bounded `incident_resource_page(uuid,integer)`. Legacy callers therefore retain their existing behavior beyond 50 results; this proposal does not solve the legacy endpoint's large-result performance limit by silently truncating its response.

The capacity writer retains its signature, operator check, resource-row lock, version conflict and reserved-capacity checks. Its audit detail remains restricted to trusted machine fields. Notes are limited to 2000 raw PostgreSQL text characters before masking; the trimmed note must contain 3–2000 characters. Storage uses `nullif(trim(mask_pii(p_notes)),'')`, matching the earlier logger's normalization. Excess surrounding whitespace now counts toward the raw cap; existing stored notes are not rewritten. This is a character limit, not a 2000-byte UTF-8 limit.

The retention guard keeps the policy in the held draft: authors, media uploaders and retained staff attribution block account/profile hard deletion with `RETENTION_REVIEW_REQUIRED`, including a demoted staff member's historical global audit actions. It has no metadata, QA or caller exemption. Empty accounts and report-free citizen responders retain their existing removal/GPS-redaction behavior. **This guards profile deletion; it does not prevent privileged direct incident deletion, whole-table truncation, disabling triggers, or other administrator DDL.** No foreign key or cascading-delete rule is rewritten.

Optional snapshots retain authenticated staff attribution, technical status/priority/count/version fields and changed-field names. They do not copy free citizen strings or GPS values. Service writes do not impersonate staff. Audit insertion is synchronous: an insertion failure rolls back the human edit. Some existing RPCs change facts and increment version in separate statements; snapshot versions reflect the triggering statement, while the existing action log records the completed action. Installing these triggers does not reconstruct historical before/after states.

## Optional index limits

Unit 04 uses `CREATE INDEX CONCURRENTLY` in a dedicated session outside `BEGIN`. The first index can succeed while the second fails; this unit is not atomic. Cancellation or the 30-second statement deadline can leave an **INVALID index**. Inspect existence and `pg_index.indisvalid` after every attempt and before any retry. Do not blindly retry or skip an existing invalid index. Any repair, removal or replacement requires a separately reviewed action; this proposal supplies no automatic repair or removal SQL. PGlite verifies accepted statements/catalog results, not production concurrency, cancellation recovery or lock behavior.

## Isolated verification

Run only the synthetic checker:

```text
node docs/proposals/held-sql-2026-12-12/verify-proposals.mjs
```

The checker verifies the archived original hashes, all four frozen proposal hashes and the byte-for-byte identities of the three canonical files. It requires the older drafts to be absent from active migrations. It creates a fresh in-memory PGlite database, loads 19 baseline migration files while excluding all three canonical copies, then installs the approved replacements exactly once in retention → queue → snapshots order. Unit 04 is hash-checked but not executed, and its indexes must remain absent. The checker accepts no database URL, credentials or persistent database directory and makes no hosted calls. Synthetic deletion attempts and failure injection occur only in that disposable database; they are not deployment or recovery commands.

The original proposal run passed 18 checks with exit 0; local canonical reconciliation reruns the same behavioral checks with the source-identity and deferred-index assertions described above. Existing synthetic row identities/content and the complete legacy function definition/owner/ACL are checked; 55 resources and 55 active reservations must remain visible to the legacy caller. Broad inherited privileges, role/RLS access, missing singleton handling, note masking/raw limits, stale versions, reserved capacity, atomic audit failures, staff attribution, empty-account removal and citizen GPS redaction are asserted. The checker installs the retention unit before either queue or snapshot units to verify its independence. Original evidence: `.data/held-sql-proposal-verification.log`; the coordinator records the fresh reconciliation result separately.

This is local SQL/behavior evidence. It does not verify a hosted restore, current hosted ACL inheritance, Auth login recovery, Storage object bytes, concurrent competing writes, or deployment readiness. The recovery set described in `docs/MIGRATION-SAFETY-AUDIT-2026-12-12.md` remains incomplete; approval for this limited beta accepted that gap rather than resolving it. Current live function definitions/owners/ACLs and catalog/history drift still need the coordinator's execution checkpoints. Keep retention protection independent if a later snapshot or UI change needs revision. No blanket down migration or data restore is proposed.

## Frozen source identities

| Unchanged original archived under `originals/` | SHA-256 |
| --- | --- |
| `20261212071922_review_queue_reliability.sql` | `74080d27bbfbe4251356df9d61780a75c4163f2522bd980762bf8160446df5c3` |
| `20261212081809_protect_incident_retention.sql` | `b6c74942326e4377913681db1a64555ab7c9e32cf060d41da784e4f403ef4e46` |

| Frozen SQL source (canonical units 01–03 match these exact hashes) | SHA-256 |
| --- | --- |
| `01_review_queue_reliability.sql` | `0aae282aea61fea5a67c50c936b7857c7409e7fe303f91267ca7a8482b7a5914` |
| `02_protect_incident_retention.sql` | `5b566c17f334565379d5dde1c2d2d3298c7ff1159116b2640147ea4deb9569a9` |
| `03_staff_state_audit.sql` | `a53384473ebbad962c238a21b4436576f32e3986b76b9ea983ba7a801c137cd4` |
| `04_review_audit_indexes.sql` | `28732813564a4751b7264847edd7f16077a8d2bea54aa16e017c923592867cf2` |

`SHA256SUMS.txt` also records both archived originals, all three canonical migration copies, this README and the exact verifier source. Hashes identify the reviewed bytes; execution approval remains limited to the explicit units above. Unit 04 has no canonical copy.
