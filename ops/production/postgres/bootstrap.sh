#!/usr/bin/env bash
# The official entrypoint sources this on a fresh volume. Isolate shell state.
(
  set -euo pipefail
  export CS_RUNTIME_PASSWORD="$(< /run/secrets/db_runtime)"
  export CS_MIGRATOR_PASSWORD="$(< /run/secrets/db_migrator)"
  if [[ ! "$CS_RUNTIME_PASSWORD" =~ ^[0-9a-f]{48,128}$ ||
        ! "$CS_MIGRATOR_PASSWORD" =~ ^[0-9a-f]{48,128}$ ||
        "$CS_RUNTIME_PASSWORD" == "$CS_MIGRATOR_PASSWORD" ||
        "$CS_RUNTIME_PASSWORD" == "$POSTGRES_PASSWORD" ||
        "$CS_MIGRATOR_PASSWORD" == "$POSTGRES_PASSWORD" ]]; then
    printf '%s\n' 'Invalid or non-distinct CareerSync database role secrets' >&2
    exit 1
  fi
  if ! psql -X --no-password -U postgres -d careersync -v ON_ERROR_STOP=1 >/dev/null 2>&1 <<'SQL'
\getenv runtime_password CS_RUNTIME_PASSWORD
\getenv migrator_password CS_MIGRATOR_PASSWORD
BEGIN;
CREATE ROLE careersync_app LOGIN PASSWORD :'runtime_password';
CREATE ROLE careersync_migrate LOGIN PASSWORD :'migrator_password';
REVOKE ALL ON DATABASE careersync FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE careersync TO careersync_app, careersync_migrate;
GRANT USAGE ON SCHEMA public TO careersync_app;
GRANT USAGE, CREATE ON SCHEMA public TO careersync_migrate;
COMMIT;
SQL
  then
    printf '%s\n' 'CareerSync database role bootstrap failed; do not start the API' >&2
    exit 1
  fi
)
