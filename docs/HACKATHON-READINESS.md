# Hackathon release decision — 11 December 2026

## Decision

Freeze new features. Submit SAHAY as multilingual disaster-report triage with preserved evidence, independent humanitarian needs and human review. Keep the existing implementation; defer optional capabilities in the presentation instead of deleting working code under deadline.

The website and Singapore worker are deployed. The hosted authenticated synthetic report/image/AI/review/receipt/responder journey and the separate live public-signup/password-recovery flow passed. Brevo SMTP IP blocking stays enabled with only the approved Supabase sending IP authorized. Use the anonymous synthetic demo for a predictable judging walkthrough. Successful drills are not proof of model accuracy, push delivery or tested large-scale capacity.

## Judge links

- [Control-room synthetic demo](https://sahay-web-production.up.railway.app/demo)
- [Citizen synthetic demo](https://sahay-web-production.up.railway.app/demo?view=citizen)
- [Real account sign-in](https://sahay-web-production.up.railway.app/login)
- [Observed deployment and configuration](DEPLOYMENT.md)

Use the synthetic demo for anonymous judging. It contains prepared examples; new demo reports do not call a model. Do not provide public administrator credentials.

## Required before calling the release ready

| Priority | Work | Status | Acceptance |
| --- | --- | --- | --- |
| P0 | Finish Brevo Free setup and Supabase SMTP | Passed live email rehearsal | Confirmation and reset emails arrived; public-origin callbacks, authenticated access, password replacement and replacement-password login passed. Temporary account removed. Email confirmation and SMTP IP blocking stay enabled. |
| P0 | Rehearse hosted signed-in flow | Passed API/RPC rehearsal | A short synthetic report completed AI assessment and private image playback, staff review and owner receipt. Original evidence stayed unchanged and role boundaries held. |
| P0 | Verify private live tracking | Passed hosted RPC and desktop/mobile browser checks | Victim and assigned responder can explicitly share phone GPS, revoke access and Stop. Maps show fresh positions and accuracy; manual fallback remains available. No emergency dispatch. |
| P0 | Complete release checks | See dated verification | Current unit/database, browser, TypeScript and production-build results are in the [verification record](VERIFICATION.md). An earlier passing checkpoint does not certify later edits. |
| P1 | Fix dedicated-page duplicate comparison | Fixed and tested | Authorized staff can compare; completed links become read-only and resist stale responses. |
| P1 | Repair the verified-location map | Fixed, deployed and checked live | Provider-compatible tile requests and full-size clickable markers. Ten focused desktop/mobile map checks passed; real streets and source review verified on the public site. |
| P1 | Finish submission package | Repository/video pending | Current README, working demo link and script are prepared. Publish the intended source and recording, excluding secrets/local data. |

Brevo SMTP setup resumed at the owner's request; its IP restriction and the 25-call AI ceiling were preserved. Source publication and a submitted recording have not yet been completed. Hackathon-specific submission rules were not provided, so no assumptions about their exact requirements are made here.

## Keep, defer and avoid adding today

**Keep in the main story:** original multilingual report, English/Hindi/regional readings, evidence-backed priority, visibly unknown facts, independent needs, human decisions with notes, citizen receipt and last confirmed responder position.

**Keep available as secondary capabilities:** offline outbox and idempotent delivery, map review, a small image upload, conservative duplicate suggestions. Demonstrate a capability only after its relevant rehearsal passes.

**Defer from today's demo:** personal WhatsApp inbox automation and new planning groups (only a design exists), SMS/hotspot gateways, weather/push setup, large bulk batches, long voice/video processing, inventory/reservations, new dashboards and broad redesign. Optional code need not be deleted. No additional paid service is authorized.

Do not add another model, vector database, framework upgrade or architecture rewrite for this submission. Do not claim measured model accuracy, zero hallucinations, automatic dispatch or disaster-scale throughput.

## Capacity and presentation rules

- Production has one worker with concurrency 1 and a 12-request/minute gate; retain these settings for the 0.5 GB runtime allocation.
- The approved shared cumulative ceiling is 25 AI reservations. The latest 11 December check found **18 used, leaving 7**. Do not raise or reset the cap without authorization.
- A short ordinary text report normally uses one extraction call and one translation call. Longer text is translated in roughly 900-character chunks; transcripts, attachment registration races and retries can add calls. Seven remaining reservations are at most three fully translated short text reports before other usage; failed reservations are not refunded.
- When that limit is reached, report admission still preserves evidence for manual review. The worker records an unavailable assessment instead of inventing facts or making further paid calls. Citizen receipts now distinguish completed processing from an actual assessment. This does not increase AI capacity.
- Use only a few short synthetic messages; submit the next after the prior job completes. Do not fill the queue with bulk imports during rehearsal. Keep a clearly identified completed example ready so presentation time does not depend on model latency.
- Large allowed media has not been measured against the 0.5 GB worker limit. Use one modest image or a short precompressed clip only after checking processing, playback and worker stability.
- The deployed hackathon release disables web sleeping to avoid a cold start during judging, using only approved free/trial credits. Restore sleeping after judging if conserving credits is more important than first-request latency; changing it requires another deployment. See [Railway serverless behavior](https://docs.railway.com/deployments/serverless).
- Duplicate suggestions consider a bounded recent corpus, not every message ever received. They require human confirmation and are distinct from area/need planning groups.

## Three-minute presentation

1. **0:00–0:25:** Explain the problem: mixed-language flood reports overwhelm a control room. State that the walkthrough uses synthetic exercise data.
2. **0:25–1:05:** Open a prepared report; show the original, translations, priority reason and supporting evidence. Label prepared demo readings honestly.
3. **1:05–1:45:** Show separate needs. Record a human decision and resolve one need with a note; show that another unresolved need remains active.
4. **1:45–2:20:** Show citizen feedback, then the [tracking exercise](https://sahay-web-production.up.railway.app/demo?view=rescue): start the fictional victim/team shares, explicitly allow the assigned team, and open the two-marker map. Explain that actual phone sharing requires permission and an open page. Show unknown location remaining unknown on a separate report.
5. **2:20–2:45:** Include a clearly identified clip of a verified live assessment, if available. Otherwise explain that new reports in the public synthetic demo remain unassessed.
6. **2:45–3:00:** Close with the working demo/source links and the distinction between decision support and an emergency service.

Avoid signup, camera permissions, district configuration and live model waiting during the recording. Finish the same steps in a rehearsal before recording.

## Historical release-review evidence — 11 December 2026

These observations describe an earlier checkpoint. Consult the [verification record](VERIFICATION.md) for later source checks and their limits.

- Release checks passed on 11 December: **509 unit/database tests across 61 files**, **68 desktop/mobile browser checks**, and the production build including TypeScript.
- Public health/config/demo/login/register/postal search returned HTTP 200; unsigned protected pages redirected to sign-in. All 34 referenced browser JavaScript/CSS assets loaded without the configured private Supabase, model or VAPID values.
- Railway reported the worker online without recent failures; the web service was sleeping normally and subsequently responded to the public smoke check. Supabase recorded a fresh worker heartbeat.
- The hosted report rehearsal passed password/cookie authentication, image upload and private playback, actual AI extraction and three language readings, three needs, independent resolution, staff review and owner feedback, private audit and manual team-position updates. Both temporary accounts and exact objects were cleaned up; no active test job remains. That drill used confirmed QA accounts; the separate public email rehearsal below verifies confirmation and recovery.
- The initial restricted full unit run was stopped after environment failures and a fork termination timeout. The identical isolated storage tests subsequently passed 30/30 with required permissions, including junction and local HTTP fixture cases. That checkpoint's complete run passed 509/509 with those permissions; no tests were skipped or assertions weakened.
- Fixed full-page comparison, completed comparison-dialog closure and hosted duplicate-link acknowledgment/version fencing. Real-component demo tests and mocked-HTTP hosted regressions reproduce the defects and verify the repaired behavior.
- The repaired website deployment succeeded; its post-deploy public-route, protected redirect and 34-asset checks passed. The local production server was restarted on the same tested source and passed its health check.
- A separate live email rehearsal passed public signup, delivery, confirmation and recovery callbacks, citizen access, password replacement and replacement-password login; zero email-QA accounts remain. The callback's container-host redirect was reproduced, fixed, tested and deployed.
- Browser TUS/Realtime transport, larger media/ASR, opted-in push delivery, source publication and the submission recording remain separate acceptance items.
