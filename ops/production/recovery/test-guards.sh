#!/usr/bin/env bash
# Local test: malformed invocations must stop before using Docker or GPG.
set -euo pipefail
here=$(dirname -- "${BASH_SOURCE[0]}")
for tool in backup restore; do
    [[ -f $here/$tool.sh ]] || { echo "Missing $tool.sh" >&2; exit 1; }
done
reject() {
    local result rc=0 expected=$1
    shift
    result=$(bash "$@" 2>&1) || rc=$?
    if [[ $rc != 1 || $result != "recovery: $expected" ]]; then
        printf 'Unexpected guard result (%s): %s\n' "$rc" "$result" >&2
        return 1
    fi
}
reject 'use a full uppercase OpenPGP recipient fingerprint' "$here/backup.sh" /unused /unused test /unused not-a-fingerprint /unused
reject 'supply a trusted lowercase SHA-256 digest' "$here/restore.sh" /unused not-a-digest /unused
reject 'end the archive name with .dump.gpg' "$here/restore.sh" /unused.sql "$(printf '%064d' 0)" /unused
printf '%s\n' 'PASS: malformed inputs rejected before Docker/GPG'

# No PostgreSQL or Docker should be contacted if either validation input is absent.
fixtures=$(mktemp -d)
trap 'rm -f -- "$fixtures/backup.sh" "$fixtures/common.sh" "$fixtures/check-catalog.sql" "$fixtures/check-owner.sql"; rmdir -- "$fixtures"' EXIT
cp -- "$here/backup.sh" "$fixtures/backup.sh"
{
    cat -- "$here/common.sh"
    printf '\nlocal_docker() { fail "Docker must not be contacted"; }\n'
} > "$fixtures/common.sh"
for present in check-catalog.sql check-owner.sql; do
    cp -- "$here/$present" "$fixtures/$present"
    reject 'could not read backup validation SQL; no archive published' "$fixtures/backup.sh" \
        /unused /unused test /unused "$(printf '%040d' 0)" "$fixtures/forbidden.dump.gpg"
    [[ ! -e $fixtures/forbidden.dump.gpg ]]
    rm -- "$fixtures/$present"
done
printf '%s\n' 'PASS: either missing validation SQL file blocks backup before Docker'
