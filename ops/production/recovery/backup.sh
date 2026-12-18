#!/usr/bin/env bash
# COMPOSE_FILE COMPOSE_ENV_FILE PROJECT GPG_HOME RECIPIENT_FPR OUTPUT.dump.gpg
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P) || exit 1
source "$here/common.sh"
[[ $# == 6 ]] || fail 'usage: backup.sh COMPOSE_FILE COMPOSE_ENV_FILE PROJECT GPG_HOME RECIPIENT_FPR OUTPUT.dump.gpg'
[[ $5 =~ ^([0-9A-F]{40}|[0-9A-F]{64})$ ]] || fail 'use a full uppercase OpenPGP recipient fingerprint'
[[ $6 == *.dump.gpg ]] || fail 'end the archive name with .dump.gpg'
[[ $3 =~ ^[a-z0-9][a-z0-9_-]*$ ]] || fail 'invalid Compose project name'
# Load both checks successfully before connecting or creating staged ciphertext.
validation_sql=$(cat -- "$here/check-catalog.sql" "$here/check-owner.sql" 2>/dev/null) ||
    fail 'could not read backup validation SQL; no archive published'
local_docker
[[ -f $1 && -r $1 && -f $2 && -r $2 ]] || fail 'Compose and environment file paths must be readable'
configure_gpg "$4"
parent=$(dirname -- "$6")
private_dir "$parent"
parent=$(realpath -- "$parent")
out=$parent/$(basename -- "$6")
[[ ! -e $out && ! -L $out ]] || fail 'archive path already exists'

compose=("${docker_cli[@]}" compose --env-file "$(realpath -- "$2")" -f "$(realpath -- "$1")" -p "$3")
pg_args=(-w -h /var/run/postgresql -p 5432 -U postgres -d careersync)
pg=("${compose[@]}" exec -T -u postgres db env -u PGOPTIONS)
tmp=$(mktemp -- "$parent/.careersync-encrypted.XXXXXXXX")
trap 'rm -f -- "$tmp"' EXIT
trap 'exit 1' HUP INT TERM
# Keep the checked, read-only transaction open until pg_dump has imported it.
# This prevents an owner change between validation and the dump snapshot.
coproc CS_SNAPSHOT { exec "${pg[@]}" psql -X -qAt -v ON_ERROR_STOP=1 "${pg_args[@]}" 2>/dev/null; }
snapshot_read=${CS_SNAPSHOT[0]}
snapshot_write=${CS_SNAPSHOT[1]}
snapshot_pid=$CS_SNAPSHOT_PID
printf '%s\n' 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;' \
    "$validation_sql" 'SELECT pg_export_snapshot();' >&"$snapshot_write" ||
    fail 'could not request a validated backup snapshot'
if ! IFS= read -r -t 20 snapshot <&"$snapshot_read" || [[ ! $snapshot =~ ^[0-9A-F]+-[0-9A-F]+-[0-9]+$ ]]; then
    fail 'catalog or private owner validation failed; no archive published'
fi
"${pg[@]}" pg_dump "${pg_args[@]}" --snapshot="$snapshot" --format=custom --no-owner --no-privileges --lock-wait-timeout=10s \
    --exclude-table-data=public.browser_sessions --exclude-table-data=public.oauth_flows \
    --exclude-table-data=public.auth_quota --exclude-table-data=public.gmail_sync_state \
    --exclude-table-data=public.gmail_review 2>/dev/null |
    "${gpg_cli[@]}" --trust-model always --recipient "$5" --output - --encrypt > "$tmp" ||
    fail 'dump/encryption pipeline failed; no archive published'
printf '%s\n' 'ROLLBACK;' '\q' >&"$snapshot_write" || fail 'snapshot connection ended unexpectedly'
exec {snapshot_write}>&-
wait "$snapshot_pid" || fail 'could not close the backup snapshot'
[[ -s $tmp ]] || fail 'empty ciphertext; no archive published'
sha=$(digest "$tmp") || fail 'could not hash ciphertext'
sync -d -- "$tmp" || fail 'could not sync ciphertext'
# A hard link on the same filesystem publishes atomically without replacing a file or symlink.
ln -T -- "$tmp" "$out" || fail 'cannot publish archive without replacing an existing path'
printf 'SHA256=%s\nARCHIVE=%s\n' "$sha" "$out"
