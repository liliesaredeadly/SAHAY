# SAHAY implementation plan: Next.js and Supabase

The complete initialization brief supersedes the Fastify/Vite deployment architecture. Keep tested provider, source-grounding, media normalization and regression tests as reusable modules. Do not erase existing work. The user will configure Meta and Supabase later.

1. Install Next.js App Router, Tailwind, shadcn primitives; create the navy responsive shell and an explicitly synthetic demo. Verify production build and rendered navigation.
2. Add Supabase SSR authentication, protected dashboard, relational migrations, private buckets and role policies. Test database invariants and role boundaries without cloud credentials; document live integration checks still required.
3. Intake via validated server routes; immutable reports and jobs persisted atomically. Direct private storage uploads avoid proxying large video through web functions. Queue work runs in a separate Node worker.
4. Seven versioned intelligence stages use a strict schema, exact source evidence and separate disaster, per-need urgency and overall severity. Unknown values remain null. Confidence never lowers an urgent report silently.
5. Version-checked human actions, source-based duplicate linking, independent need status, resolution notes and audit events. Only humans resolve; all needs must resolve before an incident archives.
6. Validate media signatures and bounds, normalize video, sample timestamped frames and separate audio. Transcription failures are visible and leave manual review available. Never infer visual locations or sum people across frames.
7. Verified coordinates only on Leaflet map; archive filtering/reopen, real-query analytics, measured-or-unevaluated Trust panel and priority resource suggestions.
8. Run TypeScript, meaningful Vitest/Postgres/security/media tests and production build. Add setup, environment, migration, worker and Vercel deployment instructions. Report cloud-dependent checks honestly.

Shared contract: types/domain.ts. Root owns app/api, lib/supabase, services and worker integration. UI agent owns pages/components/hooks. Database agent owns migrations and database tests. Intelligence agent owns lib/ai, lib/intelligence and their validation/tests. No automatic dispatch; no real citizen data in demo; no secrets in client or repository.
