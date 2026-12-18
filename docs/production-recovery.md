# CareerSync encrypted PostgreSQL recovery

Use only the named production project you have explicitly been authorized to operate. Never attach the walkthrough cluster, an old pilot volume or an existing database to the recovery target. Runtime credentials, TLS keys, OAuth secrets, trusted key material and release configuration are not in the database archive; keep protected, separately recoverable copies according to your host policy.

## Key custody, retention and backup

Run from Linux Bash or WSL with the local Unix Docker socket (not Git Bash; avoid binary stream conversions). Have the owner verify and pin the full fingerprint of an OpenPGP encryption key through a separate trusted channel. The backup operator uses a mode-0700 GPG home containing the corresponding public key only. Store the private key in separate protected custody, use a passphrase and keep a tested offline recovery copy. Rotate keys under change control; retain decryption capability for archives through their expiry. Store encrypted archives off-host in access-controlled storage, preferably immutable, and record the SHA-256 digest in an authenticated manifest, separately from the archive. A checksum alone cannot authenticate origin; verify the manifest before restoring. Never put keys, decrypted data or evidence with real CRM fields into incident tickets or Git.

Proposed starter policy (confirm before deployment): daily encrypted backups, 14 days of recoverable copies, and an extra retained pre-upgrade snapshot until the release is accepted. Proposed RPO ≤24 hours and RTO ≤4 hours are targets, not measurements. Alert on a missed backup, low free space, and failed copy or verification; don't purge the last known recoverable backup, or automate deletion until retention/storage policies are approved. Rehearse recovery before release and after key or major schema changes, and periodically on the schedule selected by the operator.

```bash
bash ops/production/recovery/backup.sh compose.prod.yaml \
  /srv/careersync/private.env careersync-private /srv/careersync/backup-public-keyring \
  "$VERIFIED_RECIPIENT_FINGERPRINT" /srv/careersync/backups/2026-01-01.dump.gpg
```

The output directory must already be operator-owned mode 0700. Verify the Compose project and source volume against the release inventory; schema checks cannot identify a different enrolled instance. The script checks the catalog, migration and enrolled owner in the same PostgreSQL snapshot used by `pg_dump`, streams the custom-format dump through GPG, syncs the ciphertext, and publishes it without overwriting an existing path. Capture the printed ciphertext digest and validate the off-host copy. No plaintext archive is staged. It preserves data and identity ownership but deliberately excludes browser sessions, pending OAuth flows, auth quota rows and fixture-only Gmail state/reviews. Restore requires fresh sign-in; keep identities, data and auth-audit contents private. SQL inside an archive must be trusted; restore only archives created by this workflow and verified against an authentic manifest.

## Isolated restore

Preload the pinned PostgreSQL 18 image in `compose.prod.yaml`. Use a separate offline-capable keyring; unlock it via your approved GPG agent workflow before using the batch script. Do not put a passphrase on its command line.

```bash
recovery_id=$(bash ops/production/recovery/restore.sh \
  /srv/careersync/backups/2026-01-01.dump.gpg "$TRUSTED_SHA256" /srv/careersync/recovery-private-keyring)
docker exec -u postgres "$recovery_id" psql -X -d careersync_recovery \
  -c 'SELECT version_num FROM alembic_version;'
```

The restore creates a new `careersync_recovery` database in a new socket-only container without networking, port mappings or source mounts. It verifies digest and GPG integrity before creating a target, then restores in a transaction, validates catalog, private owner and excluded tables, reapplies application permissions, and probes schema/record reads and identity locking under the restricted application role before commit. If any stage fails, do not cut over; investigate the isolated run and use a fresh verified source archive. The default target is disposable with a 2 GiB tmpfs; stopping it discards it. For a retained rehearsal, append `--retained`; Docker allocates a fresh anonymous volume, never a supplied one. Record the container ID and inspect the network and mount; stop/start that same container and recheck the fingerprints before treating the retained copy as usable. Use an encrypted host filesystem before retaining anything sensitive. The recovered roles are not production logins, and neither mode provides promotion or cutover. A durable replacement-cluster cutover still requires separate authorization and rehearsal, including setting credentials, production-role authentication, readiness and sign-in validation.

For synthetic proof, use `fixture-seed.sql` only against a newly migrated disposable database. Run `fixture-fingerprint.sql` as its superuser on source and restored databases; compare byte-for-byte under the same client options (`psql -X -q -At -v ON_ERROR_STOP=1`). It checks complete retained rows plus join integrity for applications, tasks, interview preparation and schedule, CV versions, correction history, idempotency, and owner associations; it also verifies binary transport with a fictional sentinel. Never run this fixture on a real database. Inspect `docker inspect` to confirm the restore is isolated; stop the restore container by its returned ID when done. See `production-verification.md` for measured local results and open checks.
