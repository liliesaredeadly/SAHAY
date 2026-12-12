# Account deletion and incident retention

The 12 December 2026 follow-up found that deleting an Auth account could cascade through its profile into historical incidents and source reports. Deleting a report-free operator could also set audit, verification, resolution and duplicate-decision actor IDs to null. New private-source owner foreign keys already blocked some new-author deletions, but historical reports and independent staff attribution were not consistently protected.

CLI-created migration `20261212081809_protect_incident_retention.sql` adds a `BEFORE DELETE` profile guard. It refuses deletion while the identity authored an incident/report, uploaded retained evidence, made a recorded staff audit decision, or is referenced by verification, resolution, duplicate, resource-check or resource-approval records. The exception is the generic `RETENTION_REVIEW_REQUIRED`; the complete deletion transaction rolls back. Existing foreign keys and retained records are unchanged.

The staff audit check uses the role recorded with the event, so later demotion cannot discard the original staff decision's attribution. Account metadata, synthetic/QA flags, service-role access and caller privileges do not bypass the guard. There is no privileged cleanup RPC or automatic purge.

Empty accounts remain deletable. A report-free citizen responder with only temporary assignment/GPS activity also remains deletable: the established Auth deletion path clears their assignment and coordinates. Citizen-only GPS audit activity does not become a permanent staff-decision record. Report authors are protected regardless of their role or whether their incident is active, rejected or resolved.

Real retained accounts require an explicit retention review before account deletion. Synthetic verification cleanup may deliberately remove only an independently proven exact fixture incident and its associated test data, after the worker/object checks and session revocation, then delete the now-empty fixture account. This does not authorize bulk cleanup, metadata-based exemptions, deletion of real incidents, or erasing unrelated staff history to make an account empty.

The isolated SQL tests exercise historical active sources, resolved sources and resolution history, review-only and demoted staff attribution, independent verification/resolution/duplicate actors, citizen responder redaction, empty accounts and exact synthetic fixture cleanup. These are local tests; root deployment must review and apply the migration separately.

## Staff state snapshots

The same unapplied migration adds `incident_state_changed` and `need_state_changed` events after meaningful staff updates. The database supplies the authenticated actor ID, current operator/administrator role and event time. Incident snapshots retain previous/current status, verification status, severity, affected-person count and statement versions. Need snapshots retain the need ID/domain, previous/current status and urgency, and statement versions. Unknown values remain JSON null.

An allowlist records which technical fields changed. Changes to title, reported place, injury text and explanation record only the field name; their free text and exact coordinates are not copied into these snapshots. Service-role processing cannot create staff snapshots, including when a service request has a nonempty staff subject. Mere version or worker bookkeeping updates produce no state event. Existing action, notes, completed versions and review-quality samples remain intact.

These are truthful statement snapshots rather than reconstructed whole-action histories. Some existing review routines update facts and increment their version in separate statements, so a state snapshot can have equal previous/current versions. The existing completed action record still contains the resulting action version. Historical decisions are not backfilled with invented previous values.
