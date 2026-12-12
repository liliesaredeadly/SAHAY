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

## Production recovery gate

Before inviting operational use, assign a backup owner, offsite encrypted destination, key custodian, retention and incident recovery objectives. Suggested pilot targets are a24-hour recovery point and4-hour recovery time; these are proposed targets until a timed full rehearsal proves them.

1. Capture/checksum complete consistent exports and private media; verify encrypted artifacts and key recovery, then copy them to the authorized offsite destination.
2. Restore into a new isolated project/database. Never run recovery over the active project as a verification step. Restore roles/schema before data in the order required by the current CLI guide, and rebuild private buckets/object bytes and Auth/provider configuration securely.
3. Reconcile report/incident/need/audit/job/object totals and exact checksums; verify RLS with independent citizen/operator/admin/field-viewer accounts. Check that raw sources stay restricted, human decisions survive, expired leases recover and resolved incidents retain evidence.
4. Test authentication/session/redirects, private playback, explicit tracking consent and worker readiness without dispatching or sending emergency messages. Reserve any live model calls within the unchanged25-total ceiling.
5. Record measured recovery point/time and sign off before changing application connections. Preserve the old deployment/database and the restore evidence until rollback is no longer needed.

Application resolution never deletes incident evidence. This change adds no automatic incident/raw-message retention purge. Cancelled-upload cleanup only removes explicitly cancelled objects after authority checks; accepted media and important incident/audit records remain. Choose a documented data-retention policy before real citizen operations.

Hosted physical backup inventory could not be checked through the connected database tools. No usable CLI management session was established for backup access; no login token was requested or read. This does not establish whether credentials exist in another store. The limitation remains explicit until an authorized dashboard/management check and real isolated restore are completed.
