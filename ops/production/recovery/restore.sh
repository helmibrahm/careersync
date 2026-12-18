#!/usr/bin/env bash
# ARCHIVE.dump.gpg TRUSTED_SHA256 GPG_HOME [--retained]
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P) || exit 1
source "$here/common.sh"
[[ $# == 3 || ( $# == 4 && $4 == --retained ) ]] ||
    fail 'usage: restore.sh ARCHIVE.dump.gpg TRUSTED_SHA256 GPG_HOME [--retained]'
[[ $2 =~ ^[0-9a-f]{64}$ ]] || fail 'supply a trusted lowercase SHA-256 digest'
[[ $1 == *.dump.gpg ]] || fail 'end the archive name with .dump.gpg'
local_docker
[[ -f $1 && -r $1 && ! -L $1 ]] || fail 'archive must be a readable regular file, not a symlink'
configure_gpg "$3"
private_dir "$3"
staging=$(mktemp -d -- "$(realpath -- "$3")/.careersync-restore.XXXXXXXX")
id=
keep=0
cleanup() {
    rm -f -- "$staging/archive.gpg"
    rmdir -- "$staging"
    if [[ -n $id && $keep == 0 ]]; then
        "${docker_cli[@]}" rm -fv "$id" >/dev/null ||
            printf 'recovery: failed to remove disposable container %s; quarantine it\n' "$id" >&2
    fi
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
cp -- "$1" "$staging/archive.gpg" || fail 'could not copy ciphertext'
[[ $(digest "$staging/archive.gpg") == "$2" ]] || fail 'ciphertext digest mismatch; no database created'
"${gpg_cli[@]}" --decrypt "$staging/archive.gpg" >/dev/null 2>&1 ||
    fail 'OpenPGP decryption/integrity check failed; no database created'

pg_image=postgres:18.7-bookworm@sha256:e742a2668255221388004f3a42b6150a2103f5054ab3a4a93ae9e4f01e551c35
db=careersync_recovery
# Docker assigns a new identity and (if retained) a new anonymous volume.
# Neither mode accepts a volume name, host mount, network or published port.
if [[ ${4:-} == --retained ]]; then
    storage=(--mount type=volume,destination=/var/lib/postgresql)
else
    storage=(--rm --tmpfs /var/lib/postgresql:rw,nosuid,nodev,size=2g)
fi
id=$("${docker_cli[@]}" run -d --pull=never --network none "${storage[@]}" \
    --label com.careersync.recovery=isolated \
    -e POSTGRES_HOST_AUTH_METHOD=trust "$pg_image" -c listen_addresses='' \
    -c log_min_messages=fatal -c log_error_verbosity=terse -c log_min_error_statement=panic \
    -c log_parameter_max_length=0 -c log_parameter_max_length_on_error=0) || fail 'could not create isolated recovery container'
[[ $id =~ ^[a-f0-9]{64}$ ]] || fail 'Docker did not return a container ID'
# The image briefly starts a socket-only server during init. Wait for the final PID 1.
for ((i=0; i<60; i++)); do
    init=$("${docker_cli[@]}" exec "$id" cat /proc/1/comm 2>/dev/null) || init=
    [[ $init != postgres ]] || break
    sleep 1
done
[[ $init == postgres ]] || fail 'final PostgreSQL server did not start'
wait_pg18 "$id" postgres
psql_base=("${docker_cli[@]}" exec -i -u postgres "$id" psql -X -q -w -h /var/run/postgresql -p 5432 -U postgres -v ON_ERROR_STOP=1)
"${psql_base[@]}" -d postgres >/dev/null 2>&1 <<'SQL' || fail 'could not initialize disposable roles/database'
CREATE ROLE careersync_migrate NOLOGIN;
CREATE ROLE careersync_app NOLOGIN;
CREATE DATABASE careersync_recovery OWNER careersync_migrate TEMPLATE template0;
SQL

# With --single-transaction, pg_restore does not emit a separate large-object
# transaction. Withhold only its final COMMIT, never a matching COPY data row.
# The footer shape is checked against the pinned PostgreSQL image. If the dump
# stream or footer is invalid, psql never receives our final COMMIT.
hold_restore_commit() {
    LC_ALL=C awk '
        { if (NR > 8) print tail[NR % 8]; tail[NR % 8] = $0 }
        END {
            if (NR < 8 || tail[(NR-7)%8] != "COMMIT;" || tail[(NR-6)%8] != "" ||
                tail[(NR-5)%8] != "--" || tail[(NR-4)%8] != "-- PostgreSQL database dump complete" ||
                tail[(NR-3)%8] != "--" || tail[(NR-2)%8] != "" ||
                tail[(NR-1)%8] !~ /^\\unrestrict [a-zA-Z0-9]+$/ || tail[NR%8] != "") exit 1;
            print tail[(NR-1)%8];
        }'
}

restore_stream() {
    "${gpg_cli[@]}" --decrypt "$staging/archive.gpg" 2>/dev/null |
        "${docker_cli[@]}" exec -i -u postgres "$id" pg_restore --single-transaction --format=custom \
            --no-owner --no-privileges --role=careersync_migrate --file=- 2>/dev/null |
        hold_restore_commit || return 1
    printf '\n' || return 1
    cat -- "$here/check-catalog.sql" "$here/check-owner.sql" "$here/check-restored.sql" \
        "$here/grants.sql" "$here/../postgres/runtime-grants.sql" \
        "$here/check-runtime.sql" "$here/check-runtime-policy.sql" || return 1
    printf '\nCOMMIT;\n'
}
restore_stream | "${psql_base[@]}" -d "$db" >/dev/null 2>&1 ||
    fail 'restore, validation, or grants failed; disposable container will be removed'
keep=1
printf '%s\n' "$id"
