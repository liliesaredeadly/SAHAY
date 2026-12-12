# Personal WhatsApp intake and assistance groups

Status: proposed design, awaiting user approval. No product implementation is authorized by this document. The user confirmed that the source is a personal WhatsApp account and wants many messages reduced to useful groups by location and need.

## Recommendation and approaches

Add a staff-only WhatsApp text-export importer, then show planning groups for the same staff-confirmed locality and humanitarian need. Reuse the existing report storage, AI assessment, job queue and review controls. Groups reference individual reports and needs; they do not merge incidents.

Three approaches were considered:

- Keep manual bulk paste: least work, but the current one-message-per-line parser breaks multiline exports and loses export timestamps and provenance. Retain this as a fallback.
- Import an explicitly exported chat: recommended for the selected personal account. Staff choose what to upload; parsing preserves message boundaries and source context. This is periodic import, not live inbox monitoring.
- Connect the WhatsApp Business Platform: a future option for a dedicated business number, with business setup and webhooks. It does not meet the present personal-account choice.

No approach has yet been approved. The defaults below are the builder's recommendations.

## Personal-account constraint

SAHAY currently has no supported personal WhatsApp inbox connection. Meta documents its Cloud API and incoming-message webhooks for business phone numbers, with business account and portfolio requirements; these do not grant access to an ordinary personal inbox. Do not propose QR session scraping, a browser extension, or an unofficial account bridge as this feature. [Meta: About the WhatsApp Business Platform](https://developers.facebook.com/documentation/business-messaging/whatsapp/about-the-platform), checked 2026-12-11.

WhatsApp provides a user-triggered chat export. Its current Web instructions describe a ZIP containing text history without media; view-once and disappearing messages are excluded. The importer can only assess the content present in an export, and must show its date coverage rather than claim a complete inbox. Mobile formats can differ. [WhatsApp: How to export your chat history](https://faq.whatsapp.com/1180414079177245/?cms_platform=web), checked 2026-12-11.

## Import flow

1. An operator or administrator exports a relevant chat, then opens **Import WhatsApp messages** beside Bulk messages. No WhatsApp sign-in occurs inside SAHAY.
2. Accept a UTF-8 `.txt`, or a ZIP containing one text export. Recommended initial limits: 5 MiB uploaded and expanded text, 10,000 parsed messages per import, and the existing 12,000-character limit per message. Reject nested archives, multiple text candidates and unsafe paths; ignore media entries and explain that attachments need the existing separate media intake.
3. Parse recognized Android/iOS/Web export headers into message bodies, retaining continuation lines. Preview the detected date format, date range, timezone assumption, message count and unparsed blocks. Staff confirm ambiguous day/month order and timezone; unsupported blocks remain visible and can be corrected or excluded explicitly. Never split a message merely because it contains a newline or silently truncate it.
4. Staff choose a reusable private chat alias and review the messages before import. Display sender labels as pseudonymous source labels. Excluded messages and system notices are counted in the preview; only deliberately selected messages enter report processing. Keep the original uploaded file on the staff device; do not persist an unmasked archive in SAHAY.
5. Save each selected message as its own privacy-masked immutable original, with import ID, source-message ordinal, source timestamp as supplied, parsed timestamp when unambiguous, and receipt time separately. Apply existing server-side masking before storage and model calls. Imported senders are not SAHAY account owners: submitting staff own intake records; do not issue citizen receipts or contact senders automatically.
6. Submit bounded chunks of at most 100 through the established admission and durable processing path. Extend that path with validated import provenance rather than passing an export to today's line-based textarea or bypassing database quotas. Show accepted, duplicate/replayed, pending, failed and excluded counts. Retry only failed work. Reloading resumes the same durable import; stopping leaves already accepted sources intact.

Use a persistent import identity and per-item replay keys so exact-file retries cannot create new reports. For overlapping re-exports of a chat, compare source timestamp, stable private sender token and message-body fingerprint within that chat alias. Exports do not provide reliable native message IDs: ambiguous identical repeats must remain visible for staff review, with no silent deletion or claim of perfect deduplication. Keep contact identifiers out of model input and logs.

## Assistance groups

AI continues extracting grounded locations, need domains and urgency from each original. New messages appear immediately as pending; assessment failure leaves the source available. A message with no recognized need goes to **Needs review**, not a hidden or discarded bucket. Staff may mark conversational noise as non-operational with an audit note; it remains recoverable.

Introduce a private locality directory: state, district, canonical village/ward/neighborhood name and optional landmark, plus staff-confirmed spelling/language aliases. Assign locality to the incident, leaving each source's wording immutable. An exact confirmed alias with unambiguous state/district context may assign automatically; fuzzy or AI-suggested matches require operator confirmation. A district name alone, conflicting place evidence, or an unconfirmed translation stays in **Location needs review**. Confirming a locality is separate from verifying an incident's exact coordinates or truth.

Group active unresolved needs by `(confirmed locality ID, need domain)`, across all imports and existing reports in the workspace. For example, **Ward 7 · Food and water** may contain distinct households and incidents. An incident with medical and food needs appears in both groups through its separate need records. Staff can correct locality membership; record that action and recompute affected groups. After an existing duplicate link, use the canonical incident's locality and count the retained linked sources without counting the child incident twice.

Each group shows unresolved need-record count, distinct source count, distinct incident count, highest known urgency, unknown urgency count, oldest/newest source times and source-backed excerpts. Label these as reports/need records, never as people, households or verified demand. Do not sum affected-person counts or infer quantities. Preserve separate incidents, hazards, statuses and evidence, even when their needs appear in one planning group.

Keep critical items and unknown/conflicting urgency visibly accessible at the top level. A group uses its highest known urgency and an additional review marker for unknowns; a calm summary must not conceal a critical member. Show old and unknown source timestamps explicitly. The initial view includes all active unresolved needs, with optional date/import filters whose scope is always visible. Resolved/rejected items remain in history.

Group headings and counts can be deterministic; reuse the existing grounded need explanations and original excerpts. Avoid a new free-form AI group summary in the first version. Loading a group opens a paginated member list and original evidence. Groups have no shared Resolve, Dispatch or Verify action; staff act on each underlying need or incident.

## Boundaries, scale and acceptance

The existing duplicate detector considers at most 100 recent active incidents and suggests at most 10 candidates within conservative location/event/time gates. This is distinct from planning groups. Do not reuse its 30-minute window or corpus cap for grouping; query all eligible members with database pagination and indexed locality/need membership. Genuine incident duplicates still require the existing explicit source comparison and human confirmation.

Imports remain bounded and asynchronous. Preserve current AI call budgets and worker controls; show processing progress rather than promise instant assessment of thousands of messages. No new paid service, vector database, auto-contact, personal-inbox sync, attachment processing or automatic incident merge is included.

Before release, verify representative anonymized Android/iOS/Web export fixtures, multiline and mixed-language bodies, date ambiguity, media placeholders, unsupported input and import replay/recovery. Verify cross-import grouping, similar place names in different districts, locality corrections, multiple needs, urgent/unknown items and unchanged originals. Authorization tests must prevent citizens/field viewers from importing or accessing private chat provenance. Group totals must agree with paginated underlying records beyond 100 members.

Relevant existing seams: `components/intake.tsx`, `domains/reporting/{requests,intake,idempotency,limits}.ts`, `app/api/reports/bulk/route.ts`, `services/process-job.ts`, `domains/intelligence/pipeline.ts`, `domains/review/incidents.ts` and the existing Supabase admission/review functions. The implementation plan must specify the migration and new provenance/locality interfaces. Read the installed Next.js guides before any product code changes.

## Choices left for approval

Approve or revise these product choices together: (1) periodic staff export import for the personal account, (2) text-only first release with the proposed file/message limits, and (3) planning groups by staff-confirmed village/ward/neighborhood and need, with individual incidents and actions preserved. No implementation begins until that design is approved.

If these defaults are accepted, parser details, database names/indexes, responsive presentation and test fixture layout are left to the builder. Media import, more automatic locality confirmation, live business-number ingestion and generated group summaries require a later scope decision. Deployment work already in progress is separate from this proposed feature.
