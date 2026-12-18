# Sourced by Bash recovery scripts.
set -euo pipefail
umask 077
export LC_ALL=C
unset CDPATH

fail() { printf 'recovery: %s\n' "$*" >&2; exit 1; }

local_docker() {
    [[ $(uname -s) == Linux ]] || fail 'use Linux Bash or WSL (not Git Bash) for binary streams'
    [[ ! ${DOCKER_HOST+x} && ! ${DOCKER_CONTEXT+x} ]] || fail 'unset DOCKER_HOST and DOCKER_CONTEXT; use an approved local context'
    local context endpoint
    context=$(docker context show) || fail 'cannot determine Docker context'
    endpoint=$(docker context inspect --format '{{.Endpoints.docker.Host}}' "$context") || fail 'cannot inspect Docker context'
    [[ $endpoint == unix:///* && -S ${endpoint#unix://} ]] || fail 'Docker context must use a local Unix socket'
    docker_cli=(docker --context "$context")
}

private_dir() {
    [[ -d $1 && ! -L $1 && -O $1 && $(stat -c '%a' -- "$1") == 700 ]] ||
        fail 'use an existing operator-owned mode-0700 directory, not a symlink'
}

configure_gpg() {
    private_dir "$1"
    gpg_cli=(gpg --no-options --homedir "$(realpath -- "$1")" --batch --no-tty
        --no-auto-key-retrieve --auto-key-locate local)
}

digest() {
    local value
    value=$(sha256sum < "$1") || return 1
    printf '%s\n' "${value%% *}"
}

wait_pg18() {
    local id=$1 db=$2 version attempt
    for ((attempt=0; attempt<60; attempt++)); do
        version=$("${docker_cli[@]}" exec -u postgres "$id" psql -X -w -h /var/run/postgresql \
            -p 5432 -U postgres -d "$db" -Atqc 'SHOW server_version_num' 2>/dev/null) || version=
        if [[ -n $version ]]; then
            [[ $version =~ ^18[0-9]{4}$ ]] || fail 'expected PostgreSQL 18'
            return 0
        fi
        sleep 1
    done
    fail 'PostgreSQL did not become ready'
}

audit_catalog() {
    # Inputs: a psql command on stdin and a SQL filename as its final argument.
    local sql=${!#}
    set -- "${@:1:$#-1}"
    "$@" < "$sql" >/dev/null 2>&1 || fail 'database did not pass Phase 4.0 catalog checks'
}
