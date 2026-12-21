# CareerSync private production runbook

Phase 4.0 is a local release candidate. Do not deploy, register DNS, change Google settings, enroll a live owner, or use real data without separate approval. `compose.yaml` is synthetic development only; use `compose.prod.yaml` for private operation. Do not attach any walkthrough, pilot, or existing unverified volume.

## Prerequisites and boundaries

Use a supported Linux host, Docker Engine with Compose v2, Bash, OpenSSL, GnuPG, a trusted TLS certificate and key, and a separate encrypted backup destination. Starting planning budget: 2 vCPU, 2 GiB RAM and at least 10 GiB free, plus measured space for database growth, WAL, image builds, and encrypted backups; this is not capacity validation. Keep Docker control local to trusted operators.

Apache serves the production-only static UI and proxies `/api/` to FastAPI over a dedicated internal network. Only Apache publishes a port (loopback by default). The API and DB publish no ports. PostgreSQL is on a separate internal network with only the database, API and maintenance job; the API also has a dedicated egress bridge for the identity flow. Compose alone does not enforce a Google-only egress allowlist. Before deployment, enforce the intended network exposure and egress policy on the host, allowing DNS and HTTPS to Google's identity/token/cert endpoints as needed. Never attach unrelated services to CareerSync networks. Keep access private at the edge rather than assuming authentication makes unrestricted Internet exposure acceptable.

## Configuration and secrets

Store a Compose env file outside Git (mode `0600` on Linux) with these fields; the values below are examples, not a real domain:

```dotenv
CAREERSYNC_RELEASE=reviewed-release-id
CAREERSYNC_AUTH_ORIGIN=https://crm.example.invalid:8443
CAREERSYNC_GOOGLE_CLIENT_ID=replace-with-approved-client-id.apps.googleusercontent.com
CAREERSYNC_SECRETS_DIR=/srv/careersync/secrets
CAREERSYNC_HTTPS_BIND=127.0.0.1
CAREERSYNC_HTTPS_PORT=8443
CAREERSYNC_TIME_ZONE=UTC
# Change all three if the dedicated proxy subnet overlaps an existing route.
# Keep the static proxy IP inside the subnet and outside the dynamic range:
CAREERSYNC_PROXY_SUBNET=10.203.40.0/28
CAREERSYNC_PROXY_IP=10.203.40.2
CAREERSYNC_PROXY_DYNAMIC_RANGE=10.203.40.8/29
```

The origin is the URL clients actually use; an explicit nondefault port must be included. Use distinct random lowercase hex credentials (e.g. `openssl rand -hex 32`) for `db-admin`, `db-runtime`, `db-migrator`, and a separate 32-byte hex `auth-key`. Supply the OAuth client secret in `google-client`, certificate/full chain in `tls-cert.pem`, and private key in `tls-key.pem`. Keep the parent directory restricted and grant file read access only to the trusted operator and the service identities that need it: Apache and backend use UID/GID 65532, PostgreSQL uses its image's `postgres` identity. File-backed Compose secrets are binds, not a key vault; Compose won't remap UID/mode on these files. Confirm access via read checks, not printing values, and account for rootless/user-namespace mappings. The db consumes runtime/migrator passwords only for fresh-volume bootstrap; changing a file alone does not change an existing PostgreSQL role password. Rotate role passwords and files together during a controlled offline window. Do not store values in build args, Docker env literals, shell arguments, Git, or logs.

## Apache and Google identity

`web/production/httpd.conf` is the included standalone Apache TLS virtual host. Provide the canonical host and a certificate for it; do not copy over or change an existing host's Apache configuration. If approval later chooses a different ingress topology, review the same-origin routing and trusted peer anew. The provided API trusts TLS headers only from the pinned Apache proxy address and same-container loopback for readiness. Apache removes supplied forwarding headers, sets its own HTTPS indication, and preserves Host for application validation. Do not use wildcard proxy trust, expose API directly, or place another proxy on the trusted subnet. Account for private DNS, firewall/VPN, certificate renewal and redirect/HSTS policy before rollout. No HTTP listener is included. Do not use `curl -k` as an acceptance check.

When separately approved, configure a dedicated Google web OAuth client for identity only, not Gmail or Calendar. Use the exact canonical `https://<approved-host>[:port]/api/v1/auth/callback` as the authorized redirect URI. The app requests only `openid email`; enable no provider APIs or extra scopes for this release. Pre-enroll one operator-attested, verified, case-sensitive Google `sub` offline; never infer it from email or use first-login enrollment. See [authentication](authentication.md) for proof, replacement and revocation. Phase 4.0 does not verify live Google sign-in. A production bundle ignores `?mode=local`; the private API never registers Gmail/fixture routes.

## Startup, schema and update

Use one fixed project name for a real instance and a different, disposable project for every local rehearsal. From the repo root on the approved revision:

```bash
cs() { docker compose --env-file /srv/careersync/private.env -p careersync-private -f compose.prod.yaml "$@"; }
cs config --quiet
cs build api web                  # record resulting image IDs and release SHA
cs up -d --wait db               # first install only: new, dedicated volume
cs --profile maintenance run --pull never --rm --no-deps maintenance
cs --profile maintenance run --pull never --rm --no-deps maintenance python -m alembic current
cs --profile maintenance run --pull never --rm --no-deps maintenance python -m alembic check
cs --profile maintenance run --pull never --rm --no-deps maintenance python -m careersync.owner_admin enroll
cs exec -T -u postgres db psql -X -w -v ON_ERROR_STOP=1 -1 -U postgres -d careersync \
  < ops/production/postgres/runtime-grants.sql
cs up -d --no-build --pull never --wait api web
```

Before startup, use a clean operator shell: unset inherited `CAREERSYNC_*` values so they cannot override the protected env file. Compare the resolved image references (`cs config --images`) and local `docker image inspect` IDs to the approved release manifest; after startup compare the containers’ `.Image` fields to those same IDs. Never repoint a release tag. First installations must pull the exact pinned PostgreSQL reference before using `--pull never`; verify the DB image ID and volume separately before an update.

The authenticated DB health probe checks runtime access and the migration role. PostgreSQL's image does not rerun init hooks once `PG_VERSION` exists. If the first bootstrap aborts, stop the stack and confirm volume provenance; on a confirmed-new, empty, incomplete installation, retain the failed volume for diagnostics and start with a separate new project/volume after fixing the secrets. For any previously used volume, do not recreate or reset it; use the incident/recovery path. Suppression of raw PostgreSQL statements and nonfatal errors is intentional; use coarse API logs, container health and restricted offline operator checks rather than enabling verbose logging on a private database.

Run the transaction in `runtime-grants.sql` after every successful migration and drift check, before starting the API. It grants only the approved runtime permissions; migrations create no default runtime table grants. Keep the API stopped if this step fails. Perform enrollment only after approved identity proof and with API offline; do not re-enroll on routine updates. The expected sole migration is `0008_cv_versions`. Readiness also requires one enrolled private owner. Validate image IDs, the volume and its provenance, permissions, certificate, role separation, schema revision and DB port isolation. Keep the prior tagged image IDs and a verified encrypted pre-upgrade backup. For updates: put users in maintenance, stop web/API and quiesce writes, take the backup, run the candidate migration as the migrator, check the resulting revision/drift, then start the exact candidate images. If a migration fails, leave the API stopped; inspect sanitized operator output, disk and locks; determine the actual schema state before retrying. Do not stamp or downgrade to conceal failure. Roll back the app only if compatibility with the actual schema is verified; otherwise roll forward or restore a verified archive to a different clean cluster, validate, and separately authorize cutover. Never overwrite or delete a source volume in a recovery action.

Use `cs stop web api` and then `cs stop db` for graceful shutdown. Never use `down -v` or Docker prune on production. Restart policies restore processes, not persistent-data or certificate health; avoid boot loops by inspecting the health state and logs before repeated restarts.

## Backup and recovery

See [production recovery](production-recovery.md) for ciphertext-only backups, key management, retention, isolation and restoration validation. Run a restore rehearsal before initial deployment and periodically afterward. Never restore onto a running application database.

## Operations and first-deployment acceptance

- Inspect `cs ps`, bounded `cs logs --tail 100`, host free blocks/inodes and volume growth. The API container checks `/ready` locally; `/health` only proves the API process is alive. Missing readiness after a DB outage: check PostgreSQL health, role secret permissions, DNS/network, schema and owner enrollment; do not treat a restart as a fix for disk exhaustion. Use protected operator logs, no full HTTP traces. Apache access log records status and duration, not URLs, IPs or cookies; application access logging is disabled. Debug/error or edge logging outside this configuration needs independent review and redaction, especially callback query strings.
- Probe the canonical HTTPS origin with normal certificate validation: HTML returns 200; unauthenticated `/api/v1/applications` and `/api/v1/cv-versions` return 401; `/api/v1/gmail/review` is 404; no client query/hash enables local mode. Test a cross-origin mutation fails and ensure API/DB ports are not exposed. Check healthy state and restart persistence without resetting the volume.
- During the separately approved OAuth acceptance, verify exact redirect, removed forwarding headers, consent scope, secure host-only cookies, rejection of a non-owner, logout/revocation and same-origin CSRF. For failures verify the expected host/HTTPS/port, time sync, secret mounts, pre-enrolled subject and connectivity to the fixed Google identity endpoints. Never paste auth codes or cookies into logs.
- Record image IDs, source SHA, validated schema, backup age, isolated restore result, named incident owner, maintenance/rollback decision, and deployment authorization before declaring readiness. No deployment is authorized by this runbook.
