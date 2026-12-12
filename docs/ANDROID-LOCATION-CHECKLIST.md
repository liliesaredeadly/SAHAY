# Android location verification

Status on 13 December 2026: Android is available, but no USB cable is available. These checks are prepared, **not executed on a physical phone**. Automated geolocation fixtures and desktop mobile emulation do not establish real-phone GPS or background reliability.

## Candidate access

Record the tested commit, URL, Android version and Chrome version before testing. An existing live release cannot verify an unpublished candidate.

When a cable is available, use [Chrome's Android remote-debugging setup](https://developer.chrome.com/docs/devtools/remote-debugging/) and [USB port forwarding](https://developer.chrome.com/docs/devtools/remote-debugging/local-server) to reach a loopback-only local candidate server. Do not publish it over the LAN or change browser security flags. Chrome's forwarding panel can be used without installing an ADB CLI.

For example, forward phone port 3000 to the PC's `localhost:3000`, with the local server bound to `127.0.0.1:3000`, then open `http://localhost:3000` on the phone. Geolocation requires a secure context and user permission; localhost is a [potentially trustworthy origin](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts). Alternatively, use an explicitly approved HTTPS test preview. Deployment remains paused until separately approved.

## Device detection without incident submission

Open `/demo?view=citizen`, then **Your area → Choose your area → Detect my location**. This area picker uses the browser's device-location API. It is separate from the simulated live-rescue points.

- Grant location only when you choose to test it. Confirm a current point and estimated accuracy appear. This establishes a device fix, not a rescue-team update.
- The district lookup sends rounded coordinates to `/api/locations`; precise coordinates stay in the current device state unless you explicitly choose another sharing/saving action. Leave **Remember this pin on this device** unchecked for the basic check.
- Repeat after denying site location permission. An actionable error and manual location selection must remain available; no device pin should be invented.
- Remove any saved area afterward. Record pass/fail and error labels rather than precise coordinates or screenshots of a private location.

## Share expiry using fictional points

The live-rescue demo explicitly uses fictional points and cannot certify real GPS publishing. On an approved candidate, open a synthetic receipt, start its simulated location share, collapse its controls, and leave the page through the share's 15-minute expiry. The collapsed **Live location shared** suffix must clear after expiry. Reopen and confirm the expired point is unavailable. Browser suspension may delay a UI task until foregrounding; the expired point must not remain usable afterward.

## Integrated reporter/rescuer GPS

Prerequisites: an approved test Supabase backend, an existing synthetic report, its owner account and a separately assigned responder account. Do not create a retained production incident or spend AI calls merely to run this checklist. A dummy `.invalid` Supabase configuration and the native PostgreSQL recovery fixtures cannot provide real Supabase Auth sessions.

| Action | Expected evidence | Physical result |
| --- | --- | --- |
| Owner explicitly starts live sharing and allows Chrome location | A fresh acknowledged fix, accuracy and timestamps; only authorized viewers can read it | Pending |
| Owner separately grants assigned-team access | Assigned responder can read only the permitted share; unrelated account cannot | Pending |
| Responder explicitly shares GPS | Owner sees the assigned team's acknowledged fresh position | Pending |
| Lock phone or hide tab | Updates pause; previously received points age rather than implying continued tracking | Pending |
| Foreground/reconnect | Resume only with valid consent and a fresh device fix | Pending |
| Stop while offline | Pending removal is clearly shown; reconnect confirms revocation without replaying an old position | Pending |
| Let consent expire | Expired share disappears and cannot be read or refreshed as active | Pending |
| Reassign or revoke access | Previous responder loses access; stale sessions cannot publish | Pending |
| Sign out or switch accounts | Previous user's private location state is removed and cannot be sent by the new account | Pending |

Do not infer background service guarantees, navigation/ETA, dispatch, or GPS delivery without connectivity from these checks. The existing web feature explicitly requires foreground, online sharing.
