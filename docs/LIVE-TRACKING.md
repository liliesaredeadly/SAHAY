# Live rescue tracking

Website: https://sahay-web-production.up.railway.app

Training flow: https://sahay-web-production.up.railway.app/demo?view=rescue

## Set up a rescue assignment

1. The responder creates an ordinary citizen account and verifies its email. Staff access is unnecessary for sharing an assigned task's GPS.
2. An operator or administrator opens the original report in the control room and selects **Manage rescue assignment**.
3. Enter the responder's verified email and team name, confirm the team is responding, then save. Assignment does not send a message or dispatch assistance.
4. The responder signs into that account on their own phone and opens **Rescue tasks** (`/rescue`). Only their active assignments appear.

The control room can remove or replace the assignment. This ends the previous responder's access and location session. Manual team-position entry remains available for reports without an assignment.

## Share the victim's location

1. On **My reports**, open **Private reporter location** for the submitted report.
2. Select **Share live for 15 minutes** and allow the browser's location request. Wait for the server to confirm the share.
3. Open **Private rescue tracking**. If a team is assigned, select **Allow [team] to see my location**.

The existing reporter share goes to the owner and control room. The assigned responder sees that private GPS only after the separate Allow action. Until then, they can see the verified incident destination, when one is recorded.

**Remove team access** ends the responder's permission while retaining the control-room share. After revocation or grant expiry, stop the old reporter share and start a fresh one before allowing access again. Reassignment requires fresh permission for the new assignment.

A one-time reporter point remains available to the owner/control room until removed. Its separate team permission lasts at most 15 minutes.

## Share the responder's location

1. Open the assigned task under **Rescue tasks**.
2. Select **Start sharing my location** on the responder's own phone and allow location access.
3. Keep the page open and connected. Sharing lasts 15 minutes; Start again explicitly when another session is needed.
4. Update **Rescue status** deliberately. **Arrived** does not resolve the incident. Select **Stop sharing my location** when tracking should end.

Stop immediately releases the phone's GPS watcher. If offline, **Stop pending** means the server has not yet confirmed removal; reconnect to finish it. Locations also expire automatically.

## Read the map accurately

- The tracking panel refreshes about every five seconds while open, visible and online.
- **Current** means capture and receipt are at most 20 seconds old; **Delayed** means up to 60 seconds. Older or unavailable points are hidden.
- Accuracy is the device's estimate. A successful connection is not proof of a fresh fix.
- **Load private map** discloses the viewed map area to OpenStreetMap. Follow and recenter controls use received measurements; there is no invented route or arrival estimate.
- Hidden or offline pages pause GPS collection. A website cannot guarantee continued tracking while a phone is locked or the browser is suspended. Reopen it for a fresh fix.

The training flow shows both actors on one page and uses distinct fictional points. Its tracking buttons never request device GPS. Existing area-search tools are separate and can request a real device position after their own explicit action.
