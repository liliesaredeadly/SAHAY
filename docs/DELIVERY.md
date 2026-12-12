# Citizen report delivery

The signed-in citizen outbox saves the source and its files on the device before attempting delivery. Each report has a stable key. The control room admits a report once per owner and key, whether SMS, the hotspot or the browser reaches it first.

| Citizen sees | What happened |
| --- | --- |
| Saved on this device | IndexedDB committed the source and attachments. Keep the browser data. |
| Received by hotspot | The local station committed the report to SQLite. The station can forward after the phone leaves. |
| Received by control room | Central intake returned the report UUID after committing the report, incident and processing job. Assessment, verification and dispatch have separate statuses. |

## Reloading the dashboard offline

Open the signed-in citizen dashboard once while connected so the browser can install its offline page. If you later reload during an outage, enter the report text and an optional landmark, then select **Save on this device**. Keep the recovery code. After reconnecting, sign in using the same browser and open **Report delivery → Recover a report saved offline**. Enter the code and confirm the account that should send the report. A fresh offline page saves text and a landmark. A signed-in page that stayed open can also queue attachments.

## Try the disconnected station on one computer

With the project's dependencies installed and Node 22.14 or later, run the local exercise.

```sh
node --import tsx scripts/relay.ts --local-demo
```

1. Open the loopback address printed in the terminal. Enter a fictional observation, place and the exercise access code. Save the new report.
2. Keep the displayed hotspot receipt and select **Check delivery status**. The station starts disconnected and shows that the report is waiting.
3. Type `online` in the same terminal and press Enter. Check the receipt again after the next retry. The local simulator supplies the control-room receipt. Select `offline` in the terminal to repeat the outage with another report.
4. Stop the exercise with Ctrl+C. Each run creates a fresh temporary SQLite database. Use fictional content. The simulator keeps its central receipts in memory for the run.

The following tests exercise the real route handlers and SQL migrations against a local PostgreSQL-compatible test database. They also cover a station restart, a lost receipt after central commit, account isolation, opt-in, spoofed window messages and deferred attachments.

```sh
npx vitest run tests/delivery.test.ts components/delivery-actions.test.tsx
```

Run `node scripts/relay-browser-drill.mjs` for an automated headless Chrome exercise against a loopback station and its simulated uplink. Local runs use installed Chrome. In CI the drill uses Playwright’s installed Chromium.

## SMS fallback

Open the signed-in citizen dashboard while connected. It receives a report-signing pass valid for 30 days when account delivery is configured. Keep this page open when connectivity drops. Save the report, select **Other ways to send**, read the sharing notice and check the SMS box. An optional second checkbox requests one receipt SMS to the sending phone. **Open SMS composer** prepares the message. The citizen reviews the destination and presses Send in the phone’s messaging app.

The packet includes the account UUID, report key, expiration, signature, complete saved text, reported place, language choices and any pending attachment count. It carries a signature for these fields. The account signing pass stays in the authenticated page. Sender phone numbers do not identify SAHAY users. The gateway receives text and account identifiers in ordinary SMS. Carrier coverage, multipart support and charges depend on the operator. SAHAY limits packets to 600 UTF-16 units. Longer reports can transfer intact over the hotspot or internet. Opening the composer leaves the report in the device queue.

An operator with an existing SMS-enabled Twilio number can configure its incoming-message webhook to POST to the exact HTTPS URL with the classic account-token, HMAC-SHA1 form signature. The route validates every form field, the expected account and destination, plus the account-bound packet signature and receipt choice. With explicit reply consent, the admission transaction reserves one reply for that report. The webhook returns TwiML instructing Twilio to send only the short receipt ID to the incoming sender. Duplicate webhooks and messages without reply consent return empty TwiML. A lost webhook response or carrier failure can prevent the acknowledgement from reaching the handset. The committed receipt remains available on reconnect. [Twilio webhook signature validation](https://www.twilio.com/docs/usage/security) · [Incoming messaging webhooks](https://www.twilio.com/docs/usage/webhooks/messaging-webhooks)

Configure these private environment variables on the **Next server**.

| Variable | Value |
| --- | --- |
| `SAHAY_DELIVERY_SIGNING_KEY` | A random 32-byte secret encoded as 64 hex characters. Rotating it invalidates issued passes and signatures. Keep it off the station. |
| `SAHAY_SMS_NUMBER` | Existing inbound E.164 number operated for this service. |
| `SAHAY_TWILIO_ACCOUNT_SID` | Account SID associated with that number. |
| `SAHAY_TWILIO_AUTH_TOKEN` | That account’s webhook authentication token. |
| `SAHAY_TWILIO_WEBHOOK_URL` | Exact public URL `https://<control-room-host>/api/delivery/sms` with no query or trailing slash. |
| `SAHAY_RELAY_PUBLIC_ORIGIN` | Trusted HTTPS station origin reachable on relief Wi-Fi. Loopback HTTP works for a local exercise. |
| `SAHAY_RELAY_TOKEN` | Separate random 32-byte hex secret shared with the station. |
| `SAHAY_RELAY_OWNER` | UUID of a dedicated, least-privileged citizen account for walk-up station forms. |

Only complete channel configurations appear as citizen actions. Central gateway routes also need the existing server-side Supabase connection and service-role configuration. Apply `supabase/migrations/202612100011_delivery.sql` after the earlier migrations. The privileged admission RPC validates channels and shares the online per-owner quota and serialized transaction.

## Operate a relief hotspot

Use a laptop or small computer with persistent private storage and an access point. Set up the local network, DNS and trusted HTTPS endpoint before the outage. Keep the TLS endpoint and portal assets available locally. Publish the station URL and local access code on site. A phone can open this form on local Wi-Fi even if it has never visited SAHAY.

Configure the **station service** and run `node --import tsx scripts/relay.ts`.

| Variable | Value |
| --- | --- |
| `SAHAY_RELAY_DB_PATH` | Absolute path in an existing private data directory outside the web root. Use disk encryption and OS permissions for the station account, including the SQLite WAL and SHM files. |
| `SAHAY_RELAY_ACCESS_CODE` | Locally distributed code, 12–128 characters. It authorizes submissions at this station. |
| `SAHAY_RELAY_PUBLIC_ORIGIN` | Same station origin configured on the Next server. |
| `SAHAY_RELAY_TOKEN` | Same forwarding token configured on the Next server. |
| `SAHAY_CONTROL_ROOM_ORIGIN` | Trusted HTTPS control-room origin. The station POSTS to `/api/delivery/hotspot`. |
| `SAHAY_DASHBOARD_ORIGIN` | Trusted citizen dashboard origin for handing saved packets and local acknowledgements between browser windows. Optional for a standalone form. |
| `SAHAY_RELAY_PORT` | Optional loopback port, default 8787. |

The Node process binds to `127.0.0.1`. Route the station HTTPS hostname through a local reverse proxy to this listener and preserve the public Host header. Use a certificate trusted by participating phones and firewall the listener to the station network. Keep access logs free of bodies, credentials and receipts. The browser can exchange a saved report with the station when both windows are reachable in the same browser session. It checks the popup window, the configured station origin and the report key before showing **Received by hotspot**. The manual transfer accepts the same packet, with its receipt shown on the portal.

Walk-up reports belong to the configured station account. Central intake requires that account to have the citizen role. The access code and request origin are checked before a local write. The station masks common personal identifiers in walk-up text. Account packets retain the owner and key from the original device. The control room authenticates packets at the recorded time of station acceptance, so a packet accepted before its pass expires can survive a longer outage. Synchronize the station clock before use.

The queue admits up to 500 submissions and caps request bodies at 128 KiB. It issues a random receipt after a durable SQLite commit. Batches forward with bounded backoff and retry if the uplink fails or the central response is lost. A matching central UUID receipt clears the local body. Confirmed local receipts expire on subsequent admission after seven days. Pending reports stay queued until confirmed. A permanent validation failure is held for the station operator. After correcting the upstream cause, restart the service with `--retry-held`. A full station refuses new admissions and tells the citizen to keep their source.

Files remain in the originating browser for authenticated upload. A media-only fallback includes the number of attachments to follow and creates a traceable report before upload. Preserve the originating account and browser storage, then open the dashboard after reconnecting. If the signed-in page was closed during the outage, the standalone station form is available at the posted URL. Physical Wi-Fi coverage, cellular routing, power-loss recovery on the selected storage hardware, carrier behavior and field receipt timing require an on-site pilot.
