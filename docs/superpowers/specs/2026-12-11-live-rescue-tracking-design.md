# Private live rescue tracking

The user asked for delivery-app-style tracking, delegated decisions with “Decide and build it,” and explicitly included victims sharing live GPS. This extends the deployed SAHAY website; existing hosting stays on free/trial credits and the shared AI cap remains 25. This feature uses no AI calls.

## Experience

An operator assigns one existing, email-verified account to one original report, confirms the responding team and supplies its name. Assignment grants only that task's tracking privileges, never a staff role. The report owner cannot be their own responder. Assigning clears the old manual team point; revoking/reassigning clears GPS and victim-access consent. The existing manual location editor remains available when no assignment exists.

A signed-in `/rescue` page lists only the account's active assignments. Each task offers “Start sharing my location” for 15 minutes, Stop, On the way and Arrived. GPS permission is requested only on the explicit Start action and belongs to the rescuer's own device. Arrived is a deliberate status change, separate from resolving the incident. The page explains that the phone must keep the page open; browser backgrounding/offline pauses collection. No native background-tracking promise.

Victims keep the existing one-time/live-15-minute GPS controls from migration 010. That existing audience remains the owner and control room. After a GPS session is acknowledged, the victim may separately allow the named assigned team to see this shared location. This grant is bound to the exact victim GPS session/version, assigned account and assignment revision. It lasts at most 15 minutes, never beyond the GPS session's expiry. Stop, new GPS consent, reassignment, closure or explicit team-access revoke invalidates the grant. Before consent, responders see only a verified incident destination, if available.

The citizen receipt offers a private tracking panel: team name, operational status, GPS freshness, accuracy and expiry. Mount only the expanded tracking panel, with at most one expanded receipt. Poll every five seconds while visible and online. Staff can observe the same tracking state alongside assignment controls. Exact points disappear on failed reads, offline state, authorization/account changes, stop, expiry, closure or reassignment. Current means both capture and receipt age <=20 seconds, delayed <=60 seconds, unavailable thereafter. A successful poll never refreshes a GPS timestamp.

An optional readonly Leaflet map displays labelled team and victim/destination markers with GPS accuracy circles. Loading it is explicit and discloses that OpenStreetMap receives the viewed map area. Use canonical OSM tiles with origin-only referrers, preserve attribution and prevent the global SVG icon rule from clipping Leaflet renderers. Display an understandable tile error with retry. Follow/recenter controls preserve deliberate user pan/zoom; interpolate briefly only between accepted fixes in the same session, respect reduced motion and never extrapolate. Straight-line distance may be labelled as such; no invented road route or ETA. No precise locations in URLs, logs, browser storage or analytics. External navigation remains an explicit, disclosed action.

## Private data and concurrency

Add a private rescue assignment/state table and a separate victim-audience grant table. Enable RLS, revoke all direct table access (including service_role), use narrowly granted SECURITY DEFINER RPCs with fixed search_path and explicit auth.uid checks. Return only minimal task context to responders, never the staff feed/source media/other reports. Public/anonymous users have no tracking access.

Use separate counters: assignmentRevision for assign/reassign/revoke; controlVersion for status changes; sessionVersion for start/stop/tombstones. GPS updates change captured/received timestamps only, so they never reset the staff's edit form. UUID session + expected assignment revision + base session version prevents old fixes from reviving shares. Start is idempotent, fixed 15-minute consent, stop-before-first-upload creates a tombstone. Accept only finite coordinates/accuracy and capture times within 60 seconds past / five seconds future, strictly increasing for updates. Serialize against original incident/report changes with consistent lock order. Closing/rejecting/relinking the original incident clears assignment, GPS and grants and advances fences; reopening never restores them. Existing worker cleanup RPC is extended to remove expired new GPS/grants without consuming model calls.

The client captures latest-only GPS, throttles uploads to at most one per five seconds, aborts/fences late responses, and holds no coordinate queue/history. Pause watchers when hidden/offline, restart with a fresh fix on foreground/online within the original consent window. Expiry, auth switch, signout, unmount and pagehide release the watcher. Stop releases GPS immediately and persists only cancellation identifiers until the server acknowledges; offline UI says “Stop pending—connect to confirm.” Retry stops only under the matching authenticated account. On remount, a valid server session is displayed but collection never silently resumes without a local explicit consent.

## RPC and TypeScript contract

New shared types live in `types/rescue-tracking.ts`:

```ts
type RescueStatus = 'on_the_way' | 'arrived';
interface RescuePoint {
  sessionId: string | null;
  latitude: number; longitude: number; accuracy: number;
  startedAt: string; expiresAt: string; capturedAt: string; receivedAt: string;
}
interface RescueTrackingState {
  reportId: string; active: boolean;
  assignmentRevision: number; controlVersion: number; sessionVersion: number;
  assignment: null | {responderId: string; teamName: string; status: RescueStatus; assignedAt: string};
  teamPoint: RescuePoint | null;
  victimPoint: RescuePoint | null;
  destination: null | {label: string; latitude: number; longitude: number};
  victimAccess: {allowed: boolean; canAllow: boolean; expiresAt: string | null};
  permissions: {canAssign: boolean; canPublish: boolean; canGrant: boolean};
}
interface RescueTask {reportId: string; title: string; teamName: string; status: RescueStatus}
interface RescueConsent {id: string; base: number; assignmentRevision: number; start: number}
interface RescueFix {latitude: number; longitude: number; accuracy: number; timestamp: number}
```

Owner/staff may receive the private victim point under existing 010 authorization even without a team grant; assigned responder receives it only under the matching valid grant. A victim once-point is representable with expiresAt set to the grant expiry for a responder, or now+15min for owner presentation (this does not alter the existing 010 record). `victimAccess.allowed` always describes the responder audience, not the owner's permission. Return sessionId only to the respective GPS publisher; all other callers see null. Team/victim coordinates older than 60s may be returned by server within consent, but UI must not render them.

RPC names and named parameters (all UUID IDs, bigint counters):

- `read_rescue_tracking(p_report_id)` -> RescueTrackingState.
- `list_my_rescue_assignments()` -> RescueTask[]. Active assigned tasks only, max100, deterministic order.
- `change_rescue_assignment(p_report_id,p_assignment_revision,p_action,p_email DEFAULT NULL,p_team_name DEFAULT NULL,p_confirmed DEFAULT false)` -> state. Actions assign/revoke; staff only. Email is used only for exact verified-account lookup, never returned/audited.
- `change_rescue_status(p_report_id,p_assignment_revision,p_control_version,p_status)` -> state. Staff or assigned account; active report required.
- `change_rescue_location(p_report_id,p_assignment_revision,p_session_id,p_base_version,p_action,p_started_at DEFAULT NULL,p_captured_at DEFAULT NULL,p_latitude DEFAULT NULL,p_longitude DEFAULT NULL,p_accuracy DEFAULT NULL)` -> state. Actions start/update/stop; exact assigned account only. Staff may revoke assignment but cannot impersonate the responder's GPS.
- `change_rescue_victim_access(p_report_id,p_assignment_revision,p_allow,p_location_version DEFAULT NULL,p_session_id DEFAULT NULL)` -> state. Owner only; allow requires an active acknowledged 010 session and assignment, revoke always available to owner. Reject stale grant requests, never authorize a newer session implicitly.

Errors are short safe codes: FORBIDDEN, INACTIVE_REPORT, VERSION_CONFLICT, INVALID_ASSIGNMENT, ACCOUNT_NOT_ELIGIBLE, INVALID_FIX, SHARE_CHANGED, SHARE_ENDED, INVALID_GRANT. Client exposes friendly fixed messages, never raw provider payload.

Client adapter in `components/rescue-tracking-data.ts` uses exact RPC names and exports readRescueTracking(reportId,demo), listRescueTasks(demo), assignRescue(reportId,demo,revision,email,teamName,confirmed), revokeRescue(reportId,demo,revision), setRescueStatus(reportId,demo,revision,controlVersion,status), writeRescueFix(reportId,demo,consent,fix,update,signal), stopRescueLocation(reportId,demo,consent), setVictimAccess(reportId,demo,revision,allow,locationVersion?,sessionId?). All return state except list. Demo state is memory only and synthetic; no real GPS in demo. Export a deterministic demo-state seed helper for browser tests and a synthetic point advancement control if useful.

`useRescueGps({reportId,ownerId,demo,state,onState})` is a client hook exporting {start,stop,phase,message,consent,now,pendingStop}; phases idle/acquiring/sharing/paused/error. `RescueLocationRevocations({ownerId,demo})` retries identifier-only stops. Hook uses state.permissions.canPublish and binds the current assignment/session counters. Demo Start uses synthetic coordinates clearly labelled instead of navigator.geolocation.

UI exports: `RescueTrackingPanel({reportId,ownerId,demo,mode})` mode owner/staff/responder; `RescueAssignmentEditor({reportId,ownerId,demo})`; `RescueTasks({ownerId,demo})`. Root integrates these after implementation. UI imports adapter/hook above; map internally lazy-loads browser-only Leaflet. Owner panel invokes existing readLocation to bind explicit audience grant; no backend audience change to 010. Existing ReportLocationSharing remains beside it.

## Acceptance

The read state exposes owner-only `victimAccess.canAllow` for the current acknowledged session. Revoked or expired grants consume that session: keep the unusable Allow button hidden after reopening and explain how to stop the old share and start a new one. A currently allowed grant always retains its revoke control. Only the Team GPS row displays its real expiry; the one-time victim point has no invented deadline.

Tests demonstrate assignment/account isolation and verified eligibility; GPS idempotency/order/stop/expiry/reassignment/closure; explicit victim grant binding and revocation; no role escalation/direct table/anonymous access; no control-form reset on fixes; foreground/offline/auth/late-callback fences; map provider consent, tile failure, renderer size, mobile layout and keyboard controls. Full unit/database suite, production build and desktop/mobile browser checks must pass before deployment. Live synthetic validation creates no victim reports needing AI and no real coordinates; cleanup only its own test fixtures.
