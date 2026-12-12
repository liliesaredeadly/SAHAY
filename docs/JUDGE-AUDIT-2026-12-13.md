# Judge audit — 13 December 2026

## Initial verdict, before judge-review repairs

SAHAY has substantial pilot safeguards and executed software tests. It does not have evidence for 100/100 AI accuracy, complete defect absence or unrestricted production readiness. The reviewed source is testing branch `cc3320c`; hosted/main source remains the earlier `f14d641`. The prior green Linux workflow is evidence for that checkpoint, not for later repairs.

This review separates reproduced defects, measurement limitations and operational risks. No live AI calls, emails, citizen-data mutations, migrations or deployment are authorized by an offline probe. Existing AI lifetime limits remain unchanged.

## Prioritized findings

| ID | Severity | Finding and evidence | Initial disposition |
| --- | --- | --- | --- |
| J-01 | High | Accepted, source-grounded extractions can leave literal current danger unassessed: `My child is not breathing.`, `मेरे बच्चे की सांस बंद है।`, `আমার বাচ্চা শ্বাস নিতে পারছে না।`, and native/Romanized unconsciousness variants. `domains/intelligence/policies.ts` lacks these forms. | Reproduce with a fake accepted extractor and add explicit positive/negative temporal counterexamples before a bounded policy fix. These are policy tests, not live model accuracy. |
| J-02 | High | `This isn't a prank. I am drowning.` is treated as an active prank. The scenario-negation rule misses contracted negation and can suppress the subsequent current danger. | Fix contracted/typographic negation with active-prank and quoted/past counterexamples. |
| J-03 | High | Polite/uncertain wording can suppress an independent current assertion: `Would someone help, my father is unconscious.` and `I might be injured, I am bleeding heavily now.` return unassessed in offline probes. Conversely `मेरी सांस नहीं रुकी है, मैं सुरक्षित हूं।` is falsely escalated by the broad `सांस नहीं` fragment. | Correct temporal/negation scope conservatively. Do not simply remove historical guards or split all conditional clauses. |
| J-04 | Medium | The 20-case synthetic development set is not independently responder-adjudicated. It has 15 unknown locations, 15 unknown headcounts and 20 unknown injuries. Always returning unknown matches 50/60 extraction fields (83.3%) despite missing the labelled emergencies. | Keep aggregate agreement separate from non-null recall and critical-miss measurements. No live measured result exists; `eval/results.json` is absent at this checkpoint. |
| J-05 | Medium | Four-tier critical-miss measurement groups S0 and S1, so it does not identify S0-to-S1 downgrades. Existing evaluation does not assess translation, media, per-language accuracy or calibration. | Document the measurement boundary and add an immediate-danger-specific offline baseline analysis. No accuracy guarantee. |
| J-06 | Medium | The detail view's `Model confidence` percentage does not explain that it is self-reported extraction fidelity, not incident truth probability or independently calibrated accuracy. | Clarify the label/caption while preserving the value and its separation from urgency. |
| J-07 | Medium | `services/process-job.ts` awaits processed-object `remove()` without inspecting returned `{error}` and suppresses thrown cleanup failures. A uniquely uncommitted object may remain orphaned without a durable reconciliation queue. | Make failure observable without deleting potentially referenced evidence. Durable orphan reconciliation remains separate work if it needs database changes. |
| J-08 | High — operational | The approved shared lifetime AI allowance is capped at 25. This is finite pilot capacity; sustained public AI operation is not established. | Do not raise/reset limits or spend model calls without authorization. Reports/manual review must remain available. |
| J-09 | Medium — operating boundary | Offline drafts contain raw text/location/files in owner-partitioned IndexedDB, without application encryption or automatic pending-draft retention expiry. | Shared-device threat model requires explicit consideration. Do not silently delete pending citizen reports or claim device encryption. |
| J-10 | Medium — scale evidence | Worker RPM gating and web metrics are process-local. Large response streaming still materializes DTOs/encoded bytes. | Do not claim fleet-wide rate enforcement, constant-memory streaming or measured disaster-scale throughput. |

Existing open boundaries also include the Windows-local premature server exit, physical-phone/background GPS, full hosted backup/restore and the incomplete Cloud Run deployment. The successful 837-test/84-browser/six-PostgreSQL Linux checkpoint does not resolve those boundaries.

## Measurement principles

The [NIST AI RMF trustworthiness guidance](https://airc.nist.gov/airmf-resources/airmf/3-sec-characteristics/) calls for metrics and realistic test sets that reflect intended use and differing harms of failures. Software pass counts cannot substitute for representative, independently labelled AI evaluation.

An independent reviewer authored 24 additional synthetic multilingual challenge messages without inspecting the implementation. They are exploratory cases with provisional labels, not responder-approved ground truth or a representative accuracy benchmark. Once used for fixes they become development regressions, not an untouched final holdout.

## Verification status

At report creation, judge-review repairs and their tests were pending. Subsequent results are recorded below; an earlier checkpoint does not certify later edits. Keep all publishing limited to the previously approved testing branch; `main`, deployments and migrations remain paused.

## Independent exploratory cross-review

The 24 provisional cases exposed additional defects while the first repairs were being reviewed:

| ID | Severity | Reproduction | Required boundary |
| --- | --- | --- | --- |
| J-11 | High | Bengali `এখন নিরাপদে আছে কি না জানি না` ("I do not know whether they are safe now") was labelled S4 by the affirmative-safety fallback. A mixed report describing a safe shelter and separate people being swept away also became S4. | Uncertainty about safety is not affirmative safety; one group's safety must not lower another group's supported danger. |
| J-12 | High | Explicit negative rescue/missing-person statements in English, Romanized Hindi and Bengali became active needs: `nobody is missing or needs rescue`, `nahi phase hain`, and `কেউ নিখোঁজ নেই, এখন উদ্ধারের দরকার নেই`. | Preserve native/romanized negation and keep affirmative counterparts visible. |
| J-13 | High | Current English breathing difficulty and Romanized Bengali `ekhon jole dube jacche` remained unassessed despite literal danger wording. | Add bounded, literal recognition with past/negative/figurative counterexamples. This does not establish complete linguistic coverage. |

These exploratory cases are now development inputs. Their provisional labels do not constitute an independent operational benchmark or a real-model accuracy measurement.

## Evaluation-input cross-review

**J-14 — Medium, evaluation integrity:** Parsed label JSON was trusted as a TypeScript type rather than validated at runtime. Omitting `expected.injuries` was counted as a positive injury label by the proposed diagnostic. The existing live evaluator also accepted that incomplete fixture and attempted the fixture provider before discovering any label problem. Both reproductions used synthetic local stubs, with no network or real model requests.

The repair shares strict runtime label validation between the offline diagnostic and existing evaluator, before metered reservations or provider attempts. Missing fields, invalid enums, negative/fractional headcounts and malformed need/urgency labels are rejected rather than producing plausible-looking metrics. The shipped development labels are complete; this finding does not change their observed always-abstain baseline.

## Final-review blockers found before publishing the candidate

**J-15 — High, source scope:** A second read-only cross-review reproduced four remaining policy errors in the first repair checkpoint:

- Bengali/Hindi statements explicitly denying drowning still became S0/U0.
- A clause denying danger at a school suppressed an independent assertion of two people being swept away at a ferry.
- Splitting at `but` detached current-looking excerpts from a governing quote or conditional, creating S0 suggestions from non-asserted scenarios.
- `Not everyone is safe` was treated as an affirmative all-clear (S4).

These are real policy defects in accepted-extraction stub tests. They block approval of that checkpoint and require bounded scope/negation regressions before publishing the next candidate. They do not establish the live model's frequency of producing those extracts.

A core provenance probe also reproduced the quoted-scope problem across sentence punctuation: with `He said "Our shelter is safe. Two people are being swept away."`, selecting only the second sentence lost the governing quote before classification. The repair must cover the shared source-context helper and both current and retained legacy consumers, rather than merely adding another danger keyword. A defensive blank-quote guard is also required because `indexOf('', offset)` stops advancing at the source length; validated model callers ordinarily reject blank evidence, so this is not presented as a demonstrated public exploit.

## Scope of verification

| Area | Evidence available | What this does not establish |
| --- | --- | --- |
| Authentication | SDK-mocked form tests and isolated browser journeys, including hydration/session error states | A fresh real sign-up, SMTP delivery, password recovery or hostile live account test during this review |
| Victim/rescuer location | Synthetic GPS, consent, expiry/revocation, owner isolation and browser journeys | Physical-phone background delivery, network-independent live tracking, route navigation or delivery-app ETA |
| Database security/recovery | Isolated schema/RLS tests and PostgreSQL concurrency/recovery workflow | A verified complete hosted backup, offsite encrypted retention or production restore drill |
| AI triage | Accepted-extractor stubs, local source policies, malformed-output/provider-failure tests | Representative real-model accuracy, calibration, responder-adjudicated multilingual quality or all possible wording |
| Offline reporting | Browser storage/outbox and reconnect tests | Sending to a cloud control room without any network; app-level encryption of device drafts |
| Browser lifecycle | Linux managed-browser checks and process cleanup evidence | Resolution of the separately observed Windows-local premature Next server exit |

No reviewed repair enables automatic dispatch, deletes existing incidents/accounts/evidence, changes production credentials, applies SQL or raises the shared AI allowance. Actual new test/build results must be recorded after the combined source is frozen.

## Executed checkpoint results

The following results precede the final J-15 source-context repair. They are retained as evidence, not presented as a passing final candidate:

| Check | Actual result |
| --- | --- |
| Windows full unit/database run | 955 passed, 2 failed, 957 total across 128 files; 504.71 seconds, exit 1 |
| Diagnosis of those two failures | Both failed at test fixture `symlink(..., 'junction')` setup with sandbox `EPERM`, before the application assertion |
| Unmodified storage/backup targeted rerun with normal Windows permissions | 35/35 passed across the same two files, exit 0 |
| TypeScript/route type generation | Passed, exit 0 |
| Production build with nonfunctional public Supabase fixtures | Passed, exit 0; no deployment |
| Processed-media cleanup/contracts/logging/fence focused tests | 44/44 passed across four files, exit 0 |
| Label diagnostic/evaluation/budget/packaging tests | 31/31 passed across four files, exit 0 |
| Dependency audit, 13 December 2026 IST | `npm audit --json`: 0 reported vulnerabilities, exit 0. Initial certificate failure was retried with the existing trusted Windows CA bundle; TLS verification stayed enabled. |
| Offline label diagnostic | 20 synthetic cases; 0 model calls; always-abstain agreement 50/60, positive-fact recall 0/10, critical miss rate 100%, immediate-danger misses 7/7 |

No failed assertion was removed, skipped or weakened to obtain these results. A dependency audit is a point-in-time registry finding, not a security certification.

## Remaining gates and operating limits

| Severity | Remaining item | Required evidence or decision |
| --- | --- | --- |
| High | Representative AI performance and emergency under-triage rates are unmeasured | Independent responder-adjudicated multilingual cases, untouched holdout data and an explicitly approved model-call budget; calibration and subgroup error analysis before accuracy claims |
| High | The 25-call lifetime pilot allowance cannot sustain unrestricted AI intake | Owner-approved capacity/budget decision; retain manual review and originals when exhausted. This review does not increase or reset it. |
| High | Complete hosted backup/restore and offsite recovery remain unverified | Obtain authorized export access, create encrypted backups, choose offsite storage and execute an isolated restore drill before claiming operational disaster recovery |
| Medium | Windows-local premature Next server exit remains unresolved | Reproduce and diagnose the native process exit; Linux browser success cannot prove this Windows issue fixed |
| Medium | Physical-phone/background GPS behavior remains unverified | Device and intermittent-network checks of consent, expiry, revocation, foreground tracking and browser suspension; do not promise delivery-app background guarantees |
| Medium | Processed-media orphan reconciliation is not durable | Current repair adds safe logging/review flags; durable inventory/reconciliation needs a separately reviewed design, with no deletion of possibly referenced evidence |
| Medium | Shared-device offline drafts have no application encryption/expiry | Explicit device/retention threat model and consent; avoid automatically discarding unsent reports |
| Medium | Distributed rate enforcement and large-workload capacity are unmeasured | Multi-instance and sustained-load evidence; do not describe process-local gates as global enforcement |
| Medium — submission | Cloud Run deployment is incomplete | Obtain a legitimate eligible no-deposit deployment or organizer acceptance of the Vercel URL; this audit neither creates a Cloud Run URL nor assumes an exemption |

The absence of a reproduced exploit or a reported dependency vulnerability is not proof that every security defect is absent. The appropriate current assessment is a limited pilot with explicit boundaries, not a certified production emergency system.

## Repair disposition after final local source freeze

| Findings | Candidate change | Limit |
| --- | --- | --- |
| J-01–03, J-11–13, J-15 | Bounded present-danger, negation, uncertainty, temporal and source-scope repairs; shared exact source contexts preserve ordinary, curly and literal escaped reported quotations in current and legacy pipelines | 127 new domain regressions and 22 new source/core regressions describe development expectations, not complete language coverage or real-model accuracy |
| J-06 | Extraction-confidence label/caption now explicitly states self-report, lack of truth-probability calibration and independence from urgency | Does not calibrate the model or verify an incident |
| J-07 | Returned/thrown processed-object cleanup failures now produce a restricted structured event and review flag, preserving potentially committed evidence and original retry/fence outcomes | Durable orphan inventory/reconciliation remains open |
| J-04–05, J-14 | Offline always-abstain label-distribution diagnostic; field-agreement wording; strict shared runtime label validation before diagnostic metrics and metered evaluation attempts | No new real-model benchmark was run; missing/invalid labels fail rather than producing misleading measurements |
| J-08–10 and operational gates | Explicitly documented, with existing safety/budget boundaries preserved | Not closed by this code patch |

The final frozen application source passed **404/404 affected tests across 20 files** (48.71 seconds) and TypeScript/route type generation (exit 0). Independent offline checks reconfirmed the six J-15 failures, ten complementary controls, literal escaped quotation handling and exact excerpt containment. These checks used stubs and do not consume the production model allowance.

The final candidate production build also passed (exit 0) with nonfunctional public Supabase fixtures. The complete Linux unit/browser/PostgreSQL workflow is pending at this commit checkpoint. The earlier 957-test Windows checkpoint is not substituted for that final workflow. Check the [testing-branch workflow history](https://github.com/liliesaredeadly/SAHAY/actions?query=branch%3Aquality%2Ftesting-improvements) and the dated verification results supplied with the review; do not infer success from the existence of this report.

All publishing is confined to `quality/testing-improvements`. No merge, release, migration, hosted report reprocessing, real dispatch or hackathon resubmission is part of this audit.
