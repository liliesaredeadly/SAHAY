# Pending migration safety audit — 12 December 2026

**HOLD: neither reviewed migration is applied.** When this audit was issued, all further execution was stopped. The user subsequently authorized local fixes and isolated tests, specifically keeping migrations, deployment and GitHub push paused. That later instruction permits local verification; it does not authorize production SQL or a rollout. Both reviewed SQL files remain unchanged. This audit makes recommendations and does not approve execution.

## Scope and current state

Reviewed every statement and function body in:

- `supabase/migrations/20261212071922_review_queue_reliability.sql` — 197 lines; SHA-256 `74080d27bbfbe4251356df9d61780a75c4163f2522bd980762bf8160446df5c3`.
- `supabase/migrations/20261212081809_protect_incident_retention.sql` — 81 lines; SHA-256 `b6c74942326e4377913681db1a64555ab7c9e32cf060d41da784e4f403ef4e46`.

The review also traced referenced baseline resource functions, role checks, audit logging, foreign keys and tracking deletion behavior. An independent second reviewer inspected the same SQL. After the stop instruction, only local source reads, connected schema/migration metadata reads and documentation research were performed. No raw SQL was sent to the database, tests started, accounts created/deleted, SQL edited, or service deployed. This Markdown report is the only audit output written.

Fresh connected migration history lists neither `review_queue_reliability` nor `protect_incident_retention`. An earlier attempt at the former returned declined; an expired/declined confirmation is not a successful application. Four earlier migrations had already been applied before the stop: `media_duration_contract`, `media_storage_reservations`, `private_report_sources`, and `operational_readiness`. They have not been rolled back or replayed. Website and worker deployment remain on the earlier release.

**Recommendation: keep both pending.** They contain no direct data-erasing migration statements, but the settings permissions, replacement resource API, retention scope and recovery prerequisites deserve explicit acceptance or revision before application. No claim that applying them is risk-free is justified.

## Destructive-statement inventory

| Construct | Queue migration | Retention migration | Effect |
| --- | --- | --- | --- |
| `DROP` of any object | None | None | No existing table, column, constraint, index, policy or function is dropped. |
| `DELETE FROM` | None | None | Neither file instructs PostgreSQL to delete existing rows. `BEFORE DELETE` in the retention file is a trigger event, not a deletion command. |
| `TRUNCATE` | None | None | Neither migration empties tables. Existing privileged truncate paths are not prevented by a row-delete trigger. |
| `UPDATE` without `WHERE` | One, inside `save_review_waiting_policy`, line 80 | None | Executes only on a later administrator RPC call, not while defining the function. It targets the new singleton settings table, not incidents, accounts or evidence. |
| `UPDATE` with `WHERE` | One, lines 171–172 | None | A later authorized resource update targets exactly `id=p_id`, after locking that row and checking its version and reserved capacity. |
| New cascading foreign keys / `CASCADE` DDL | None | None | Existing foreign keys and cascade rules are left in place. |
| Type conversion, column removal/rename, new constraint on an existing data column | None | None | No existing incident/account/evidence column is rewritten or converted. |
| Replacement of existing definitions | Two functions, lines 147–148 and 151–178 | None | Changes future API behavior; old function definitions need to be captured for rollback. |
| Changes to security controls | New-table RLS/policy; function/table grants and revokes | Three security-definer functions, revoked direct execution, three triggers | Described below; these are material security and operational changes even though they do not erase records. |
| Direct data write during migration application | One default row in a newly created settings table, line 66 | None | No existing operational row is backfilled, corrected or deleted. |

Function-body SQL is dormant when a function is defined. The statements inside these functions execute on future calls or triggering updates, not simply because the migration is applied.

## Queue migration: every mutating or security-relevant operation

### New read functions — lines 5–60, 96–145 and 180–193

`validate_review_queue_query`, `review_queue_ids`, `review_linked_source_heads`, `review_linked_source_page`, `review_audit_page`, `incident_resource_page` and `review_operations_audit_page` validate inputs or read existing data. They do not update incidents, merge sources, resolve needs or delete evidence. Their `SECURITY INVOKER` mode keeps the caller's existing privileges and RLS in effect. Resource/operational-audit readers also explicitly require an operator/administrator. The queue/link/source/audit readers rely on the underlying RLS rather than adding a staff-role gate to every function.

Lines 20–21, 59–60, 149–150 and 192–193 revoke new-function execution from `PUBLIC`/`anon`, then grant authenticated execution. These grants expose bounded RPC entry points; they do not grant direct table mutations. They do not modify an existing report, incident, evidence or private-location policy. Their actual effective privileges, including inherited default ACLs, should still be captured and checked before approval.

### New settings table and seed — lines 62–70

`CREATE TABLE review_waiting_settings` creates a new configuration table. Its boolean primary key and `CHECK(singleton)` permit at most one row, with `singleton=true`. `INSERT ... DEFAULT VALUES` adds that one new row with empty thresholds, so waiting indicators start disabled. It does not insert an incident or modify existing priorities.

`ALTER TABLE ... ENABLE ROW LEVEL SECURITY`, authenticated `GRANT SELECT`, and `CREATE POLICY staff_waiting_settings` apply only to the new table. The SELECT policy permits operator, administrator and field-viewer profiles to read these non-citizen settings. No INSERT/UPDATE/DELETE policy is added for ordinary callers.

**Permission gap to resolve before approval:** the file grants SELECT but never explicitly revokes table rights inherited from the creating role's default privileges. This review did not execute an ACL query after the stop, so it does not assert that excessive grants currently exist. The safest revision explicitly revokes unneeded rights from application roles and grants only the intended SELECT rights. RLS does not control whole-table `TRUNCATE`; enabling RLS alone is not an answer to an inherited TRUNCATE grant. [PostgreSQL row-security documentation](https://www.postgresql.org/docs/17/ddl-rowsecurity.html)

### Administrator settings update without WHERE — lines 71–83

The function checks the current profile is an administrator, validates allowed threshold keys/values and requires notes. Line 79 locks the settings row with `SELECT ... FOR UPDATE`; that clause is a row lock, not a data update.

Line 80 updates thresholds, version and timestamp **without a WHERE clause**. Under the table's current constraints, it can affect at most the one newly created settings row. It cannot update incidents, accounts, report text or historical audit logs. It runs only when the RPC is subsequently called. The same transaction appends a masked `waiting_policy_changed` audit entry through the existing logging function; failure rolls back the settings update.

Recommended revision: use an explicit singleton predicate, verify exactly one row was found, and fail if the settings seed is missing. This makes intent and recovery clearer and avoids reliance on a future unchanged table invariant. No such revision has been made during this audit.

### Export logging — lines 84–94

`record_review_export` is a new security-definer function. It requires operator/administrator authority, validates scope and limits the recorded row count to 0–1000. It appends a global audit record on a future call; it does not export or delete data itself. Search text is replaced by a boolean indicating whether a search was used. Lines 93–94 grant authenticated execution and revoke PUBLIC/anonymous execution for the two new writing RPCs. Their internal checks enforce administrator/operator authority; possible service-role or inherited execution grants remain unverified, so authenticated callers cannot be claimed as the exclusive effective grantees.

### Replacement of incident_resource_plan — lines 146–150

This is a real compatibility change to an existing function, even though it does not change stored rows. The baseline function in `202612100005_operations.sql`, lines 180–193, is `SECURITY DEFINER` and returns all matching resources and active reservations. The replacement is `SECURITY INVOKER` and delegates to page zero of the new reader: **at most 50 resources and 50 reservations, plus `hasMore`**.

The lower privilege mode is appropriate only when caller SELECT grants/RLS permit the required reads. Existing function ownership and ACLs survive `CREATE OR REPLACE`, but the security mode and implementation change. Old callers that assume complete arrays may silently display incomplete planning data once a page exceeds 50 entries. No resource/reservation is deleted, but visibility and decisions can be affected. Current metadata reports zero resource/reservation rows, which limits immediate exposure but does not establish future compatibility. [PostgreSQL CREATE FUNCTION documentation](https://www.postgresql.org/docs/17/sql-createfunction.html)

Safest revision: add/use the new paginated RPC for the new website while preserving the old entry point until its callers are verified and migrated, or explicitly reject oversized legacy results instead of silently truncating them. Capture the live old definition, owner and grants before any replacement. Do not deploy the new website before its required new functions are approved and present.

### Replacement of record_resource_capacity — lines 151–178

This preserves the existing signature and operator check. A null resource ID creates one future resource from validated/table-constrained details. An existing ID locks exactly that row, checks the submitted version and refuses capacity below the already reserved amount. The only existing-row UPDATE has `WHERE id=p_id`; it changes capacity, checker identity/time and version. Reservations and incident contents are not deleted or bulk-updated.

The new direct INSERT into `incident_audit_logs`, lines 174–176, records previous/current capacity and technical identifiers rather than passing the detail through the generic masking logger. Its inputs are restricted machine fields; notes are masked. Existing audit entries are not rewritten. The original transaction is rolled back if the new audit insert fails.

Low-risk formatting regression: the baseline logger trims masked notes and converts empty notes to null. This replacement uses `mask_pii(p_notes)` directly, while its length check measures trimmed notes. Excessive surrounding whitespace can therefore be stored through a direct RPC even if the website validates more strictly. Match the previous normalization and bound raw note length in a proposed revision. This is not a deletion issue.

### Indexes — lines 194–195

Both new indexes are non-unique partial indexes on `incident_audit_logs`. They do not remove or change audit rows and impose no new uniqueness requirement. Their WHERE clauses select indexed rows; they do not delete rows outside the predicate.

They are ordinary, non-concurrent index builds. They can block audit-log writes and consequently staff actions that must append audit records. Locks remain until the migration transaction ends. On a busy/large deployment, prefer separately approved concurrent index builds outside the transactional migration, with invalid-index detection and controlled recovery. PostgreSQL does not permit `CREATE INDEX CONCURRENTLY` inside a transaction block. Current metadata reports six audit rows; that is not a general production load guarantee. [PostgreSQL CREATE INDEX documentation](https://www.postgresql.org/docs/17/sql-createindex.html)

## Retention migration: every mutating or security-relevant operation

### Profile deletion guard — lines 8–30

`protect_incident_retention` is a new security-definer trigger function with a pinned `pg_catalog` search path and schema-qualified relations. It reads attribution/references in incidents, reports, media, audit logs, verification/resolution records, duplicate links and resource planning records. It raises `RETENTION_REVIEW_REQUIRED` if deleting a profile would erase an author or retained staff identity.

`CREATE TRIGGER ... BEFORE DELETE ON public.profiles` does **not** execute a deletion and does not scan/update existing profiles at installation. It changes future deletion behavior. Deleting an Auth account normally cascades into its profile; a rejection here rolls back that deletion transaction, including cascading changes made in that transaction. No existing account is disabled or deleted by installing the trigger.

The scope is broader than incident authors: **any audit entry recording this profile as operator/administrator blocks hard deletion**, including global role changes, settings changes, exports and capacity records with no incident ID. Demoting the account later does not remove historical staff attribution. This is intentional retention behavior that needs explicit policy acceptance; it can make ordinary administrator hard-delete requests fail.

Empty accounts and report-free citizen responders can still be hard-deleted when none of these protected references exists. Their pre-existing assignment/location cleanup can still clear GPS or set responder references to null. That is a future, separately requested deletion path, not migration-time data loss. There is no QA exemption or purge RPC.

Line 28 revokes direct execution of this new function from PUBLIC, anonymous, authenticated and service roles. The trigger still invokes it as designed; this does not revoke ordinary login or access to existing tables.

**Limits:** this protects a particular account/profile hard-delete path. It does not prevent privileged direct incident/report deletion, `TRUNCATE ... CASCADE`, dropping/disabling triggers, or Auth soft deletion/account updates. It introduces no new cascading foreign key and removes none of the existing ones. A row-level DELETE trigger is not a whole-database retention guarantee. [PostgreSQL CREATE TRIGGER documentation](https://www.postgresql.org/docs/17/sql-createtrigger.html), [row-security scope](https://www.postgresql.org/docs/17/ddl-rowsecurity.html)

### Staff audit snapshot functions and triggers — lines 35–79

Two new security-definer functions append future `incident_state_changed` and `need_state_changed` rows. They require a non-null authenticated JWT identity and a current operator/administrator profile. Service-worker writes are excluded, including service requests carrying a stale staff subject. Direct execution is revoked at line 77.

The new AFTER UPDATE row triggers on incidents and humanitarian needs do not change OLD/NEW rows and do not backfill history at installation. Meaningful later staff edits append allowlisted status/priority/count/version snapshots and changed-field names. Free-text titles, reported locations, injuries and explanations contribute field names only; their values, source messages, media URLs and GPS coordinates are not copied into the audit payload. Existing action/note logs remain.

**Availability effect:** the INSERTs at lines 47 and 69 are synchronous parts of the original update transaction. If audit insertion fails, the staff edit fails and rolls back; the system does not silently apply an unaudited edit. Extra row-level logs increase storage/write load and can produce several snapshots per action or linked incident. Earlier tests demonstrated rollback atomicity, but no new production failure injection was run after the stop.

Some existing RPCs update facts and then increment version in a second statement. Snapshot versions reflect the actual triggering statement, sometimes 1→1, while the completed action log records the final version. This is not lost history, but consumers must not interpret every snapshot as a whole completed action.

## Existing cascade risks that remain

Baseline `202612070001_sahay.sql` already contains `auth.users → profiles → incidents/original_reports` cascading deletes. Incident deletion cascades into reports, needs, assessments, evidence and incident audit history; staff actor references can be set to null. Existing tracking definitions can null assignments and clear temporary GPS during account removal. These two pending files do not create those paths.

The retention guard would block many dangerous account hard deletions before those cascades commit. It would not remove the existing privileged direct incident-delete or truncate paths. Those require a separate, explicitly approved retention/privilege policy. Do not test deletion against a real production account to demonstrate the guard. Use an isolated restored database and synthetic identities.

## Read-only preservation check

Fresh connected metadata after the stop reports:

| Data | Earlier observed metadata | Current metadata |
| --- | --- | --- |
| Incidents | 2 | 2 |
| Public profiles | 2 | 2 |
| Original reports | 2 | 2 |
| Incident audit logs | 6 | 6 |
| Extracted evidence | 1 | 1 |
| AI assessments | 2 | 2 |
| Humanitarian needs | 1 | 1 |
| Registered media assets | 0 | 0 |
| Auth users / identities | Not separately re-baselined in this comparison | 2 / 2 |
| Storage objects | Not separately re-baselined in this comparison | 0, across 2 buckets |

All 33 current public tables are reported RLS-enabled. No decline in the compared operational table counts was observed, and neither pending migration is in hosted history. These observations are consistent with existing records remaining present. **Metadata counts are not row-by-row identity/content checksums, a consistent transaction snapshot, a proof of current login usability, or a verification of object bytes.** No newly exported production backup or content comparison was created during this hold. With zero registered/stored media objects reported, no retained uploaded media bytes could be independently checked.

The earlier 18 focused snapshot/retention tests and whole 781-test run are historical local proof for these SQL definitions, not proof of a production restore or deployment. No tests were run after the stop. The later browser failure and unverified runner WIP remain separate release blockers; they are not grounds to proceed with SQL.

## Safest proposed migration strategy — not executed

1. **Keep the hold.** Preserve the currently deployed website/worker and the four already applied migrations. Do not reset the database or blindly replay local migrations to repair its incomplete older history.
2. **Prepare reviewed revisions first.** Add explicit least-privilege settings ACLs, a singleton WHERE/row-found check, and consistent bounded note normalization. Preserve the old resource-plan behavior until client compatibility is proven. Split the profile-retention guard from optional audit snapshots so logging rollback does not remove deletion protection. Separate index rollout when blocking writes would be unacceptable. Any revised files need a fresh diff/hash review; this report does not approve altered SQL.
3. **Capture a real pre-change recovery set.** Use a provider-supported consistent export that explicitly covers application data and Auth recovery, roles/grants/RLS, functions/triggers/indexes and migration history. Capture current definitions/ACLs of the two replaced functions, application/worker image IDs and runtime configuration inventory. Include private Storage object bytes and their manifest when present, not merely storage metadata. Keep secrets protected and out of Git/chat/logs.
4. **Encrypt and verify recovery.** Use the existing local encryption tooling only after approval; keep the key separately and restrict filesystem ACLs. The user has not chosen an offsite destination, so a local artifact is only a pre-change safety copy, not disaster recovery. Restore into an isolated supported PostgreSQL/Supabase environment first, reconcile identities/row checksums/object manifests and verify independent roles. Never restore over production as a test. No paid plan or new destination is authorized by this proposal.
5. **Rehearse the exact revised SQL on the restored baseline.** Test nonempty and empty account deletion using synthetic identities, citizen/operator/admin/field-viewer access, future edit/audit failure atomicity, more than 50 resources/reservations, existing legacy clients, concurrent resource edits and rollback. Snapshot existing rows before/after. Keep live model calls disabled for this rehearsal.
6. **After separate execution approval, apply one reviewed unit at a time.** Prefer installing the independently reviewed retention guard first, then additive queue/settings readers, then separately accepted behavior replacements/audit snapshots and indexes. Keep the short lock/statement timeouts and stop on errors or drift. Their current values are 3 seconds for lock waits and 30 seconds per statement, not an overall migration deadline. Each current file is transactional. Confirm migration history and current definitions before retrying an uncertain result.
7. **Verify preservation before deploying clients.** In a consistent read-only comparison, reconcile actual incident/report/account/evidence/audit identities and content, not only counts. Audit totals may increase during legitimate operation; compare the pre-existing ID set rather than requiring equality. Check Auth/RLS, private evidence, existing clients, catalog ACLs, policy definitions and worker liveness. Deploy the new website only once its required database functions and browser checks pass.

Supabase recommends regular CLI exports and offsite copies for free projects; its database backups do not include Storage object bytes. No working hosted backup or full production restore is currently verified for this project. [Supabase backup documentation](https://supabase.com/docs/guides/platform/backups). Local preparation and its limitations are recorded in [BACKUP-RECOVERY.md](BACKUP-RECOVERY.md).

## Rollback considerations — plan only

- **Before commit:** a failed statement/timeout aborts that migration transaction; explicitly confirm rollback/catalog state. Do not assume a declined prompt or network error means every possible operation succeeded or failed.
- **Queue rollback after commit:** roll the website back before withdrawing RPCs it requires. Restore the two replaced functions from captured live definitions, with their exact owner, security mode and ACLs. Preserve the new settings row and all audit entries; unused additive objects can remain while dependencies are reviewed. Avoid a blanket down migration or `DROP ... CASCADE`.
- **Snapshot rollback:** if synchronous logging blocks valid staff work, an explicitly reviewed removal/disablement of only the two new snapshot triggers can restore the earlier logging path. Existing action logs and all newly recorded snapshot rows must remain. Prefer a small forward fix when possible.
- **Retention rollback:** keep the deletion guard if rolling back unrelated UI/audit work. Removing it reopens historical account-cascade data loss. A genuine account-removal need requires a separate retention review, not disabling constraints or pretending a real account is a QA fixture.
- **Index rollback:** removal of only the two new indexes loses performance rather than rows, but still requires its own lock/dependency review. If concurrent creation is used later, check invalid-index state before any retry.
- **Data restore is last resort:** preserve post-change reports and audit records before considering a point-in-time restore. Restoring an older database over production can discard newer legitimate submissions; reconciliation into an isolated recovery project is safer than blind overwrite.

## Approval position

No direct migration-time erasure of existing production records was found. The remaining risks are behavior/permission/availability changes and incomplete recovery assurance, not a hidden DELETE statement. **Recommend revisions plus a verified pre-change backup/isolated restore before approval to apply.** No further execution is authorized or queued by this report. Wait for the user's explicit approval of the next concrete step.
