# Backup and recovery

SAHAY remains on the approved free Supabase tier. No offsite destination has been supplied. **There is currently no verified offsite recovery plan or production restore rehearsal.** Local tooling and synthetic tests below prepare the process; they do not protect the hosted project by themselves.

Supabase's [backup documentation](https://supabase.com/docs/guides/platform/backups) recommends regular CLI exports and offsite copies for free-tier projects. Database backups contain Storage metadata, not the object bytes. Keep private raw and processed object exports in the recovery set. Platform Auth/SMTP/redirect settings, secrets, provider configuration and bucket policies also need a separately protected recovery inventory; never commit credentials.

## Local encrypted artifacts

Use a dedicated private export folder, not the repository. Prepare consistent roles/schema/data exports with the reviewed [Supabase CLI dump command](https://supabase.com/docs/reference/cli/supabase-db-dump), plus private bucket bytes and a manifest of object paths, sizes/checksums and capture time. Freeze writes or use a consistent snapshot and reconcile object changes; copying a running dataset independently can produce an inconsistent backup. The encryption tool does not create that database snapshot or fetch any hosted data.

```powershell
node scripts/backup.mjs key --key-file C:\private\sahay-recovery.key
node scripts/backup.mjs create --input C:\private\sahay-exports --output C:\private\sahay-backup-new --key-file C:\private\sahay-recovery.key
node scripts/backup.mjs restore-files --input C:\private\sahay-backup-new --output C:\private\sahay-restore-new --key-file C:\private\sahay-recovery.key
```

Commands operate on local files only and refuse existing destination directories. Each file and the filename/checksum manifest are encrypted with AES-256-GCM and unique random nonces. Restore authenticates every file and checksum in a staging directory before publishing the restored folder. Tampering, wrong keys, unsafe paths, symbolic links, incomplete files and changed input files fail the operation. Empty files are supported. No source message or key is printed. The separate32-byte key is required forever; keep a recovery copy outside both the export and encrypted artifact directories. Restrict Windows directory ACLs and use encrypted local disks: POSIX file modes alone do not set Windows ACLs.

`tests/backup-recovery.test.ts` exercises a real PGlite snapshot through encryption/decryption and recovery, with all application migrations, synthetic exact messages, queue/audit rows, RLS roles and separately restored synthetic media bytes. This verifies the local artifact workflow and application invariants. It is not a hosted PostgreSQL physical backup or a test of production Auth identities, Supabase Storage replication, SMTP configuration or point-in-time recovery.

Creation and restore use the same portable filename rules: no case/canonical-name collisions, reserved Windows names, trailing dots/spaces or unsafe path characters; paths are at most32 levels. Destination junctions are resolved before enforcing separation from the input. Unsupported inputs fail before an archive is published; files are never silently renamed or discarded.

## Isolated native PostgreSQL17 rehearsal

The 13 December 2026 audit found that encrypted file restoration and the PGlite snapshot were already tested, but there was no native `pg_dump` → encryption → `pg_restore` rehearsal or database-to-object-byte reconciliation. The new `npm run test:restore` command fills that synthetic testing gap. It cannot export or restore a hosted project.

The [synthetic recovery workflow](../.github/workflows/recovery.yml) creates two disposable PostgreSQL17 services and runs matching PostgreSQL17 client binaries in a PostgreSQL17 job container. It uses generated fixture passwords, no production secrets and no cloud backup service. Local execution requires the same client major version and two separately initialized disposable PostgreSQL17 clusters. The fixtures must have the exact database names shown below, an empty user schema, and no existing application roles. Ordinary production endpoints and arbitrary database names are rejected.

```powershell
# Synthetic fixture values only; these are not production credentials.
$env:SAHAY_RUN_SYNTHETIC_RESTORE = 'yes'
$env:SAHAY_RECOVERY_SOURCE_URL = 'postgres://postgres:synthetic-test-only@127.0.0.1:55439/sahay_recovery_source_test'
$env:SAHAY_RECOVERY_TARGET_URL = 'postgres://postgres:synthetic-test-only@127.0.0.1:55440/sahay_recovery_restore_test'
npm run test:restore
```

The command verifies different PostgreSQL cluster system identifiers before applying the application's existing migrations to the synthetic source. It never uses `--clean`, drops a database, or restores over existing application objects. It rechecks target emptiness immediately before restore. Only loopback servers, or the two exact isolated GitHub service hostnames inside GitHub Actions, are accepted.

The rehearsal creates independent synthetic citizen, operator and administrator identities; multilingual exact source text; a human-confirmed/resolved incident; retained audit history; an expired worker lease; and separately captured raw/processed object bytes. It exports a repeatable-read PostgreSQL snapshot, encrypts the dump, explicit non-login role fixture and object bytes with the existing local archive tool, decrypts into a new directory, and checks the complete manifest/checksums before any restore SQL. Missing, unexpected, duplicate or inconsistent object references fail verification. A parent link escaping the capture directory is rejected before object bytes are read.

After native restore, it compares every fixture table's exact row digest, RLS flags, policies, table/function owners, expanded table/function/column grants, function definitions and sequence state. Grantor, grantee, privilege and grant options must match; missing canonical permission metadata fails closed. PostgreSQL can restore an implicit default ACL as an equivalent explicit owner ACL, so raw ACL formatting is retained for diagnostics rather than treated as a privilege change. Independent account checks then verify owner isolation, privileged access, anonymous/direct-private-source denial, retained human resolution, expired-lease recovery and rejection of the old worker generation. No model/provider request or emergency message occurs, and the AI allowance remains unchanged.

Successful execution writes a non-sensitive `.data/native-recovery-result.json` summary. Failure logs contain only a fixed stage and safe error code, never connection URLs, passwords, native-client stderr or source contents. Synthetic plaintext/dump/archive scratch files are removed after the run; the summary survives. CI publishes only that summary artifact after a successful job. An isolated drill's elapsed time does not establish a production RTO or RPO.

`npm run test:recovery` also runs the manifest/endpoint guard regressions and local PGlite validation of the native drill's synthetic fixtures. A PGlite fixture pass is not a native dump/restore pass. The native CI job must actually complete before its result can be claimed. Neither result verifies real Supabase Auth password/session recovery, hosted Storage replication, offsite retention, production configuration or a complete hosted restore.

## Production recovery gate

Before inviting operational use, assign a backup owner, offsite encrypted destination, key custodian, retention and incident recovery objectives. Suggested pilot targets are a 24-hour recovery point and 4-hour recovery time; these are proposed targets until a timed full rehearsal proves them.

1. Capture/checksum complete consistent exports and private media; verify encrypted artifacts and key recovery, then copy them to the authorized offsite destination.
2. Restore into a new isolated project/database. Never run recovery over the active project as a verification step. Restore roles/schema before data in the order required by the current CLI guide, and rebuild private buckets/object bytes and Auth/provider configuration securely.
3. Reconcile report/incident/need/audit/job/object totals and exact checksums; verify RLS with independent citizen/operator/admin/field-viewer accounts. Check that raw sources stay restricted, human decisions survive, expired leases recover and resolved incidents retain evidence.
4. Test authentication/session/redirects, private playback, explicit tracking consent and worker readiness without dispatching or sending emergency messages. Reserve any live model calls within the unchanged 25-call lifetime ceiling.
5. Record measured recovery point/time and sign off before changing application connections. Preserve the old deployment/database and the restore evidence until rollback is no longer needed.

Application resolution never deletes incident evidence. This change adds no automatic incident/raw-message retention purge. Cancelled-upload cleanup only removes explicitly cancelled objects after authority checks; accepted media and important incident/audit records remain. Choose a documented data-retention policy before real citizen operations.

Hosted physical backup inventory could not be checked through the connected database tools. No usable CLI management session was established for backup access; no login token was requested or read. This does not establish whether credentials exist in another store. The limitation remains explicit until an authorized dashboard/management check and real isolated restore are completed.
