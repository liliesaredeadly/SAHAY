# Live citizen user test — 12 December 2026

Target: https://sahay-livid-nine.vercel.app. This was a visible browser journey through the real application, with one disposable confirmed citizen and one clearly labelled fictional report. It used the ordinary citizen form and device outbox. No staff role was granted and the earlier blocked oversized-audit/staff-helper workflows were not run.

## Observed results

| User action | Actual observation |
| --- | --- |
| Open account pages | Live login and registration forms rendered; an empty login was blocked by required-field validation. |
| Enter invalid credentials | A deliberate nonexistent test login showed “Invalid login credentials”; the inputs and submit button became usable again. |
| Sign in as a citizen | The real sign-in form opened the citizen dashboard with no reports or pending deliveries. The temporary account was confirmed in setup; this journey did not repeat signup emails. |
| Write a report | Entered a labelled fictional English/romanized Bengali exercise and selected West Bengal/Bengali reading preferences. |
| Select a location | PIN search returned eight matching localities. The real OpenStreetMap rendered street tiles. A fictional incident pin was selected and confirmed; its description appeared in the report form. |
| Submit through the UI | The device outbox showed saving/syncing, then acknowledged a server receipt and returned to no pending reports. |
| Follow the report | Exactly one own report appeared in “My reports,” initially processing and then complete. Human review stayed explicitly pending. |
| Open the private original | The original message and reported place matched the submitted synthetic text and selected pin; access was recorded. |
| Refresh the whole page | Authentication and the same single receipt persisted. No duplicate report appeared. |
| Try the control-room URL | The citizen stayed in the citizen workspace; no control-room data was exposed. |
| Open rescue tasks | The page displayed no active assignments. The receipt correctly stated that no rescue team was assigned. |
| Inspect reporter location controls | One-time and 15-minute sharing controls, consent explanation and expiry were visible. No real-device GPS permission was requested or granted in this journey. |
| Use a phone-sized viewport | At a 390 × 844 override, the report and controls were readable; measured content width matched available width with no horizontal overflow. The override was reset afterward. |
| Sign out and revisit a private route | Private content cleared, sign-in returned, and direct citizen navigation redirected to login. |
| Inspect browser console | The observed tab returned zero error-level console entries after the journey. |

## Server-side corroboration

The one processing job finished with one attempt and no active lease. The latest assessment had no stored AI error and recorded Meta `muse-spark-1.3`, with approximately 13.76 seconds of model latency. English, Hindi and Bengali readings were present, including the expected writing systems. The stored report identified three affected people, retained an explanation, and still required human verification. No human verification or dispatch reservation was created.

Shared lifetime reservations increased from **18 to 20**, leaving **5 of the approved 25**. No ceiling was raised or reset. This one successful example does not establish translation accuracy for every language or production-scale throughput.

## Cleanup and evidence

Exact synthetic cleanup passed. A fresh, independently reviewed checkpoint bound the source/location checksums, account/run identity, incident version/time, known child rows, terminal work, empty object scope and absence of foreign staff attribution. The exact fictional incident/report was removed first; then the already empty temporary citizen account was globally signed out and removed. The helper refused any account deletion while an authored report remained.

Independent post-cleanup SELECTs confirmed all 36 scoped row checks and eight auxiliary Auth checks were zero. All 37 nonfixture dataset counts and SHA-256 digests, including the original account/incident/report IDs, remained unchanged. The shared AI counter stayed at 20 and active jobs were zero. Heartbeat/service-observation timestamps were excluded from the immutable-data comparison. Normal provider audit history and charged call counts remain.

Ignored local evidence: `.data/user-persona-ui-verification.json`, `.data/user-journey-readonly-20261212.json`, `.data/user-persona-input-proof.json`, `.data/user-persona-cleanup-proof.json`, `.data/user-persona-report-recovery.log` and `.data/user-persona-cleanup-post.json`. Credentials and plaintext authentication tokens are not recorded in this report.

No application source, SQL schema, deployment or GitHub state was changed by this test. Physical-phone GPS, background suspension and network-loss behavior were not field-tested here; the earlier synthetic live-tracking and local offline browser checks remain separate evidence.
