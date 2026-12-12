# Responder location sharing

The user delegated remaining decisions and implementation. Control-room operators and administrators will publish a responding team's manually confirmed position to one original report's owner. The existing Next.js/Supabase application and synthetic demo are retained.

## Chosen approach

Manual control-room updates fit the current roles and require no rescuer account or public tracking link. A separate rescuer-phone GPS workflow would require new identity/assignment controls. The implemented position is labelled as a control-room update, with its server update time; it is never labelled live GPS or used to invent an ETA.

Each share has a team name, `on_the_way` or `arrived` status, coordinates, update time, and a server-controlled 30-minute expiry. Publishing requires explicit confirmation that the team is responding. Staff can update or stop it. Only the original report owner and operator/administrator can read it. Citizens and field viewers cannot publish. Direct table access is revoked. No precise coordinates enter the public feed, audit log, browser persistence, or other reporters' receipts.

Shares end on expiry, explicit stop, incident resolution/rejection, or relinking to another incident. Reopening must not revive an old share. Optimistic versions reject delayed writes after another update or stop. Stop remains available on inactive incidents. No notifications, dispatch, paid API calls, new location permissions, or public links are required.

## Interface

`read_responder_location(p_report_id uuid)` returns `{version:number,marker:null|{teamName,status,latitude,longitude,updatedAt,expiresAt}}`.

`change_responder_location(p_report_id uuid,p_version bigint,p_action text,p_team_name text default null,p_status text default null,p_latitude double precision default null,p_longitude double precision default null,p_confirmed boolean default false)` accepts `share` and `stop`. A successful write increments version. Use `VERSION_CONFLICT`, `FORBIDDEN`, `INVALID_RESPONSE_LOCATION`, and `INACTIVE_REPORT` errors. `erase_expired_responder_locations()` is service-only cleanup. Mutation audit records identify the action and actor without coordinates.

Client adapter: `components/responder-location-data.ts` exports `ResponderLocationMarker`, `ResponderLocationState`, `ResponderLocationInput`, `readResponderLocation(reportId,demo)`, `shareResponderLocation(reportId,demo,version,input)`, `stopResponderLocation(reportId,demo,version)`, `visibleResponderMarker(marker,now)`, and `setDemoResponderLocationActive(reportId,active)`. Input fields are `teamName`, `status`, `latitude`, `longitude`, `confirmed`. Demo state is in memory only.

Editor props: `{reportId:string,demo:boolean,active:boolean}`. Viewer props: the same. Mount editor beside each original source's reporter-location controls only for operator/admin; mount viewer on each citizen receipt. `active` uses incident `status==='active'` or receipt review status not rejected/resolved. Both components account for demo closure. Reuse the current map picker with a responder-specific title and instructions; do not request the control-room device's GPS for a team position. Coordinate entry works if tiles fail. Show last-update age, expiry, failed/offline read states, and an external map link. Re-read on visibility/reconnect and while expanded; never display a cached point as current after a failed refresh.

## Delivery

Create migration `202612100013_responder_locations.sql`, validate using the local PGlite schema harness and authorization tests, and document deployment. The configured cloud project must receive this migration before live sharing works. Existing Supabase secrets do not by themselves supply schema-admin SQL access. Complete local/demo implementation and checks before reporting any cloud deployment requirement.
