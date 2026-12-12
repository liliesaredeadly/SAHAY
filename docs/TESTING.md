# Local verification

Use the existing installed dependencies and build the application before running browser checks:

```powershell
npm run check
npm run test:e2e
```

`check` runs TypeScript, the unit/database suite and the production build. `test:e2e` runs desktop Chrome followed by Pixel 7 mobile emulation, one profile and worker at a time. Each profile gets a dedicated local Next server, a fresh browser server/context and a separate artifact directory: `test-results/desktop` and `test-results/mobile`. It does not reuse the browser open on the user's computer or a server already listening on port 3000.

To run one profile or a focused browser journey:

```powershell
node scripts/test-e2e.mjs --project desktop
node scripts/test-e2e.mjs --project mobile --grep "both parties explicitly share"
```

Use `npm run test:e2e` for the default pair, or `node scripts/test-e2e.mjs` for explicit options; both enter the protected Windows lifecycle. The direct Node form avoids npm PowerShell-shim argument loss, which was observed to drop `--output` and treat its value as a test-file filter. Calling the Playwright CLI directly bypasses the owned-process wrapper. With both profiles, a supplied `--output` directory receives `desktop`/`mobile` subdirectories; a single profile preserves the supplied directory exactly. A desktop assertion failure is retained when the mobile profile starts.

## Chrome and worker shutdown

Windows verification requires Windows 10 or newer and PowerShell 7 (`pwsh.exe`). The runner creates a private, unnamed Windows Job at child-process creation, with no breakaway enabled, and checks that its process count drains to zero. Its targets are the processes it launches; it does not search for or kill browsers by executable name, profile, or port. Supported creation-time association is documented by [Microsoft](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-updateprocthreadattribute), with descendant handling described in [Job Objects](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects).

The normal per-profile deadline is 600,000 ms; `SAHAY_E2E_TIMEOUT_MS` accepts an integer from 1,000 through 3,600,000. Exit `0` means successful tests and cleanup; assertion failures remain nonzero, a batch timeout returns `124`, and interruption returns `130`. Native containment also covers descendants whose parent has already exited. This is bounded supervision, not a promise about undocumented OS failures inside process creation.

Run the separate shutdown fault proofs with:

```powershell
node scripts/check-e2e-lifecycle.mjs
```

They cover argument quoting, a contained pre-resume failure, parent-before-grandchild exit, deadline, repeated interruption, abrupt guard termination after observed containment, and actual Chrome/Playwright success, assertion failure and timeout. The inner assertion/timeout cases intentionally return `1`/`124`; the proof command succeeds only when those expected failures remain visible and cleanup is confirmed. These intentional fixtures are outside the ordinary application test directory. Their artifacts are under separate `.data/playwright-lifecycle-*` directories.

## Credential-free CI auth-form checks

The GitHub browser job builds and runs with a nonfunctional public Supabase URL (`https://sahay-ci.invalid`) and an explicitly fake publishable key. This enables the real local login, registration and recovery forms without connecting CI to a live Supabase project. The hydration journeys block non-origin browser requests, assert zero auth requests, and fail in CI if configuration is missing instead of silently skipping. Use the same public fixture values at build and runtime because Next.js embeds public variables during the build. These fixtures must never be used to deploy the live application.

These checks verify form hydration, disabled controls before readiness and absence of accidental submissions. They do not prove successful registration, login or email delivery. Those require the separately documented hosted checks. A local unconfigured build can still skip the hydration cases.

## Scope and release status

Local database tests use disposable synthetic fixtures, including proposed migrations. Browser journeys use synthetic reports and controlled GPS/transport inputs. They do not establish physical-phone GPS/background behavior, hosted email delivery, live model accuracy, hosted Storage/Realtime behavior, production capacity, or production backup recovery.

The three approved SQL units and the Vercel release are recorded in [the 12 December release report](VERCEL-RELEASE-2026-12-12.md); the source repository is now public. Local tests applying SQL to isolated databases do not apply it to Supabase. Changes after a dated release remain local until separately published. Cloud Run deployment remains incomplete. No live model, emergency messaging or dispatch is required for these commands. Do not infer production approval or readiness from a local pass.
