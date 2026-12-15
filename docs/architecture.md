# CareerSync — architecture, ADRs and contracts

**Status:** The local CRM and private single-owner controls are implemented, including a previous loopback identity-only Google sign-in pilot. [Gmail manual sync](gmail-live.md) is opt-in and mock-verified only. No live Gmail pilot or production deployment. [Product and Phase 1 exits](product.md) · [Threat model and provider gates](security-integrations.md).

## Phase 1.2 authentication boundary

[Authentication and operating procedures](authentication.md) cover the private same-origin HTTPS composition, identity-only Google code flow, pre-enrolled owner, PostgreSQL sessions and rate limits, audit, and migration `0002_identity`. The API derives the owner ID from validated session state (or the reserved synthetic workspace in the separate loopback mode); the repository scopes every query and write and PostgreSQL enforces same-owner links. No provider token enters the browser or CRM database. New private records must have non-null owner keys, repository scoping and cross-owner negative tests. The GEP-style frontend composes a private session gate with the existing workspace store and a credentialed repository adapter; demo remains a separate in-memory composition.

## Phase 1.1 implemented local contract (historical baseline)

The proposed production architecture below remains the target, not the deployed state. Phase 1.1 implements only the synthetic-data local stack. `backend/src/careersync` separates HTTP, validated input/output models, the CRM application service, the SQLAlchemy repository and persistence models. The API acquires one session per request; writes commit before success is returned. Application and task writes lock the same parent application row, verify the target revision on edits, and write activity in the same transaction. A stage change never writes task rows. Independent hold and archive states do not change the stage or task completion. Archived records are readable but excluded from Today and must be restored before editing.

Alembic `0001_crm` creates `companies`, `applications`, `tasks`, and `application_events`, with UUID primary keys, foreign keys, PostgreSQL `timestamptz`, stage/priority/deadline constraints and indexes for application relations, open tasks and history. Entity timestamps serialize in UTC. The local database is a single synthetic workspace, not a tenant or owner security boundary: there is no owner row, request-supplied owner ID, session or placeholder production authentication. Any later authenticated migration must establish owner keys and scope queries before real data is admitted.

| Method | Path | Purpose |
|---|---|---|
| GET | `/health`, `/ready`, `/openapi.json` | Liveness, database revision readiness and OpenAPI |
| POST, GET | `/api/v1/companies`, `/api/v1/companies/{id}` | Create and read a company |
| GET, POST | `/api/v1/applications` | List by UUID cursor or create; optional inline company and initial task are atomic |
| GET, PATCH | `/api/v1/applications/{id}` | Retrieve or edit fields, including stage, hold and archive |
| POST | `/api/v1/applications/{id}/tasks` | Add a follow-up |
| GET, PATCH | `/api/v1/applications/{id}/tasks/{task_id}` | Read, edit, complete or reopen a specific task |
| GET | `/api/v1/applications/{id}/next-action`, `/history` (same application prefix) | Next action and newest-first cursor-paged events |
| GET | `/api/v1/today` | Overdue, today and upcoming dated worklists in the configured local timezone |

PATCH requires the revision ETag in `If-Match`; effective task changes also advance the application aggregate revision. A missing `If-Match` returns `428`; a stale revision returns `412`. The generated OpenAPI JSON remains available; browser documentation pages are disabled to keep third-party scripts off the CRM origin. Reopen the editor after reviewing the refreshed record. Task deadlines are either an ISO date (end of day in the workspace timezone) or a timezone-aware RFC 3339 timestamp, with input years 1900 through 2199. Elapsed timestamps are overdue even on the same local date. The server chooses next action by priority (high → normal → low), deadline (undated last), then UUID. Today excludes completed, undated and archived work, but retains due tasks for held applications. The browser exposes date-only editing and preserves timed deadlines unless their date is changed. Application stages retain all nine approved values.

The adapter reads application pages, recent history and Today into one RTK Query cache. The local worklist is not intended for a large catalog; Today buckets currently have no pagination, and the browser loads only the first history page per application. Persistent notes, contact records, request-idempotency keys, authenticated ownership and a production deployment are deferred. Neither mode can access provider accounts. Local API startup rejects environments other than `local-development`; run it only with the supplied loopback configuration. The demo production build remains synthetic.

Backend checks, from `backend/` with Python 3.14: `python -m pip install --require-hashes -r requirements-dev.lock`, `python -m ruff check .`, `python -m ruff format --check .`, `python -m mypy`, `python -m pip_audit --require-hashes -r requirements-dev.lock`, and `python -m pytest`. To exercise PostgreSQL integration, use a disposable synthetic database: set `CAREERSYNC_DATABASE_URL` and `CAREERSYNC_TEST_DATABASE_URL` to its psycopg URL, run `python -m alembic upgrade head` and `python -m alembic check`, then run pytest. Do not downgrade an existing database for a migration test.

Local verification: 13 backend tests, 20 frontend unit/component tests and 19 Playwright browser tests passed during native verification. The Compose acceptance repeated all 13 backend tests against PostgreSQL 18.7 and the real CRM browser workflow against the containerized API. The pinned Linux image built, Alembic upgraded a fresh database to `0001_crm` with no schema drift, both services were healthy, and `/health` and `/ready` returned HTTP 200. The fictional company, application, two tasks, five activity events and next action matched exactly after restarting both containers against the same named volume. The API published only `127.0.0.1:8000`; PostgreSQL published no ports and was attached to the internal data network. Dependency audit, Ruff and mypy passed in the disposable CI test container. Its temporary tool mount permits execution and has a higher memory limit for checks; neither change applies to the running API service.

## Architecture and decision records

```mermaid
flowchart LR
  U[Owner browser] -->|HTTPS and owner authentication| E[TLS edge and React assets]
  subgraph P[Private Compose instance]
    E -->|same-origin API| A[FastAPI API process]
    A --> C[Shared monolith domain and services]
    W[Worker and scheduler - later] --> C
    T[Telethon bot process - later] --> C
    C --> D[(PostgreSQL)]
    D --> B[Encrypted backup pipeline]
  end
  A -->|identity only| O[OIDC provider]
  W -->|scoped adapters - later| G[Gmail and Calendar]
  T <-->|bot only - later| M[Telegram]
  S[Separate synthetic demo] --> SD[(Separate demo PostgreSQL)]
```

| ADR | Proposed decision | Tradeoff / revisit trigger |
|---|---|---|
| 01 — Web layers | React + strict TypeScript + Vite. `applications/` is a thin shell (providers, guarded routes, navigation). `features/{today,applications,contacts,companies,tasks,history}/` owns screens, widgets and feature-local controller hooks (`{state,events}`). `repositories/restfuls/entities/` owns typed endpoint adapters under one RTK Query API/cache; `repositories/usecases/` only where mapping/orchestration earns it. `common/` and `libs/` only for genuinely reusable pieces. | Shell → feature → use case when needed → endpoint; no cross-feature private imports, duplicate server cache, direct fetch in components, or forwarding-only layers. Form/filter state stays local or in URL. Invalidate entity/list/Today/history tags; start pessimistic for stage moves, then measure. |
| 02 — Modular monolith | One Python package/build artifact: FastAPI HTTP entrypoint, separate later worker/scheduler and Telethon entrypoints running shared application services and database adapters. Modules: identity, CRM, tasks, activity, integrations. No loop inside an API worker; bot calls use cases, not self-HTTP. | Shared release/schema and explicit boundaries reduce operational cost; process split isolates slow I/O/failures, not full security isolation. Consider separate services only for proven blast radius or throughput problems. |
| 03 — PostgreSQL only | PostgreSQL for records, sessions, outbox, leases and durable sync state. No Redis/message broker/SQLite product datastore, file/object store, or vector DB. Prefer straightforward SQLAlchemy unit of work + pooled psycopg; for initial sync SQL I/O use sync FastAPI handlers and a bounded thread bridge from async bot code, never hold sessions on the event loop. | Strong local transactions; external calls remain non-atomic. Isolate jobs/pools and index measurable queries first. Telethon starts with in-memory session if feasible; persistence outside PostgreSQL is not accepted as an unreviewed fallback. |
| 04 — Authenticated HTTPS, synthetic sibling | Target owner instance: public HTTPS hostname through a separately approved reverse proxy or tunnel, with private upstream and no DB/worker/bot host port. Strict proxy trust, separate runtime/migration/backup credentials. Demo separate origin, Compose project, network, database, volumes, cookies and secrets; no live adapters or egress. | Owner callback redirect must resolve in the owner's browser and meet provider registration; verify in a separately approved pilot. The homelab host does not expose a database port or bypass the authenticated edge. |
| 05 — Status and automation | Stage, hold, archive and task completion are independent. Store the stage as a validated wire code and hold separately (`on_hold` in DTO, with `held_at` a candidate for the database); non-linear moves do not alter tasks. Next action is a derived task projection, never a second stored application field. Provider evidence leads only to review proposals, not direct CRM changes. Calendar writes require a persisted confirmed intent. | Conservative on false positives and retries, more review work. Reconsider only after measured corpus and owner authorization. |

### Proposed backend baseline (not a lockfile)

- **Python 3.14.x**, currently a bugfix branch per Python's published status; **PostgreSQL 18** on supported current minor (official table showed **18.7**, support through **November 14, 2030**). Choose 18 for one full major's maturity over 19 without losing a useful support runway.[1][2]
- Candidate runtime lines: **FastAPI 0.166.x**, **Pydantic 2.x**, **SQLAlchemy 2.0.x**, **Alembic 1.x** (1.20.x candidate), and **psycopg 3.3.x**. Upstream pages establish the release lines, not compatibility among selected patch releases.[3][4][5][6][8]
- Defer **APScheduler 3.11.x** (single worker-side in-memory ticker; operational schedules/outbox remain in PostgreSQL; upstream warns against sharing a persistent 3.x job store across processes) and **Telethon 1.45.x** to the relevant integration tranche.[7][9]
- At authorized implementation: verify current patched releases, Python/Linux image/wheel support, peer ranges and advisories; pin resolved versions/hashes and image digest; run build, OpenAPI, integration database and migration tests. Avoid broad automatic floating upgrades; document pin rationale and a patch cadence.

## Repository shape

Phase 0 contains `web/` (strict React prototype and browser tests) and `docs/` (design and plans). Keep future directories absent until they contain real implementation:

```text
careersync/
  web/src/{applications,features,repositories}/
  web/e2e/
  docs/
  backend/                    # Phase 1: pyproject, Alembic and pytest
    src/careersync/            # shared modular monolith
      entrypoints/            # API first; worker/bot added when needed
      modules/                # domain/application, persistence adapters at boundaries
  ops/                        # Phase 1: Compose development and restore procedures
  .github/workflows/          # Phase 1: reproducible checks; no Phase 0 publication
```

## API contract sketch

Same-origin JSON `/api/v1`, RFC3339 UTC timestamps, dates `YYYY-MM-DD`, opaque UUID entity IDs. No owner ID is accepted from clients. Validate against strict Pydantic request DTOs that forbid unknown fields; distinct response DTOs omit secrets, internal joins, and provider identifiers. `PATCH` omitted means unchanged; explicit null clears a nullable field. Lists return `{items,next_cursor}`; default 25/max 100, explicit filters, fixed deterministic order, opaque cursor bound to list/filter/sort; invalid/foreign/filter-mismatched cursor fails validation. Lists are live, not snapshot exports. Proposed bounds: 32 KiB JSON, 160-char titles/names, 2,000-char notes and URLs; reject control characters and unsupported URL schemes, never fetch user URLs. Allow only intended JSON methods/content types and cap request/rate at edge and API. OpenAPI generated for contract checks, public exposure disabled.

| Phase | Routes and scope |
|---|---|
| 1 identity | `POST /auth/login` initiates OIDC (first-party origin check); `GET /auth/callback` is one-time bound redirect; `GET /session` returns owner profile subset and CSRF token, `POST /auth/logout` revokes session. Paths in this table are relative to `/api/v1`. |
| 1 entities | `GET/POST /applications`, `/companies`, `/contacts`, `/tasks`; `GET/PATCH /{collection}/{id}`. Application edits include independent `stage`, `on_hold` and `archived`; no public hard delete or bulk writes. Application list supports stage, company, hold and archive filters; both views use it. Kanban fetches per-stage pages, not an unbounded board. Tasks filter by status, application, archive. |
| 1 relations | `PUT/DELETE /applications/{id}/contacts/{contact_id}` link/unlink; precondition uses application ETag. `GET /applications/{id}/history` is cursor-paged. `GET /today` returns separately bounded overdue/today/upcoming buckets using one server time and owner timezone per request; group-specific continuation cursors bind the snapshot clock for date classification. |
| 2 candidates | `GET /integrations/gmail/status`; `POST /integrations/gmail/connect`, `/disconnect`, `/sync`; purpose-specific OAuth callback; `GET /gmail/review`, `POST /gmail/review/{id}/decision` with expected proposal and target version. No raw mail, browser user-specified search, Gmail writes, or cursor reset API. |
| 3 bot / 4 Calendar intents | Bot has no inbound HTTP route. Calendar status/connect/disconnect and purpose-specific OAuth callback; proposed `POST /calendar/setup` after explicit confirmation, `POST /calendar/intents` for local preview and `POST /calendar/intents/{id}/confirm`; `GET /calendar/intents/{id}` for status. No generic provider proxy, send route, or AI route. |

`200` read/update, `201` create + `Location`, `202` committed asynchronous intent/job (not provider success), `204` logout/remove link; return version/ETag on resource reads and affected resource response when applicable. Strong `ETag` is the resource version; require a single matching `If-Match` for edit/archive/restore/link/unlink, decision/confirmation where versioned. In one transaction conditional update or row lock + revision recheck; emit no history/version bump on effective no-op. Replays with same route, actor, key and canonical body plus preconditions return original status/result reference; the same key with different input returns `409`. Require bounded `Idempotency-Key` on creates and externally effective commands, retain ledger 24h; a provider intent/dedupe key remains independently valid for its operation lifecycle. Concurrent key reservations serialize under a unique constraint; no duplicate job on retry. API documentation must specify gone replay when the stored response reference was purged.

Error envelope: `{error:{code,message,fields:[{path,code}],request_id}}`; no submitted values, raw exception or upstream response. Example codes/status: `400 invalid_cursor`, `401 no_session`, `403 forbidden` or `csrf_failed`, `404 not_found`, `409 archived_reference` / `idempotency_conflict` / `review_conflict`, `412 stale_version`, `413 payload_too_large`, `415 unsupported_content_type`, `422 invalid_field`, `428 precondition_required`, `429 rate_limited` with retry guidance, `503 temporarily_unavailable`. Conflict UI keeps draft, refreshes latest server version and asks owner to reconcile; never silently resubmits over newer edits.

**Minimum payload shapes:** Application create accepts `{company_id, role_title, stage?, job_url?, applied_date?, notes?}`; default stage is `interested`. Detail adds `{id, version, created_at, updated_at, archived_at}` and a derived `next_action` `{task_id,title,due_date,due_at}` or null; list items omit notes. A task accepts `{title, application_id?, due_date?, due_at?}` and completion is `PATCH {completed: boolean}`; the server owns `completed_at`. Today returns `{as_of, time_zone, overdue, today, upcoming}` with each bucket shaped as `{items,next_cursor}`. History items are `{id, occurred_at, actor_kind, type, changed_fields, stage_before?, stage_after?}` with no note or contact field values. Stages use validated lowercase wire codes; lists do not use client-supplied SQL sort fields. Authentication starts via top-level same-origin POST, returning a `303` to the fixed provider authorization endpoint; callback returns a `303` to an allowlisted clean app URL.

## Relational design

Phase 0.1 contract clarification: add bounded task priority (`high`, `normal`, `low`; default `normal`) to the proposed task DTO, check constraint and completion index strategy. Order eligible application tasks by priority, deadline (undated last), then ID; do not store the projection or mutate task rows during a stage, hold or archive update. Define timed versus date-only comparisons in the owner's zone before freezing SQL or indexing the projection. Record effective hold, resume, archive, stage and task commands separately in history; no-op commands should not add events.

```mermaid
erDiagram
    OWNER ||--o{ SESSION : authenticates
    OWNER ||--o{ COMPANY : owns
    OWNER ||--o{ CONTACT : owns
    OWNER ||--o{ TASK : owns
    OWNER ||--o{ APPLICATION : owns
    COMPANY ||--o{ APPLICATION : groups
    COMPANY o|--o{ CONTACT : affiliation
    APPLICATION ||--o{ APPLICATION_CONTACT : links
    CONTACT ||--o{ APPLICATION_CONTACT : links
    APPLICATION o|--o{ TASK : context
    APPLICATION ||--o{ ACTIVITY : timeline
    OWNER ||--o{ AUDIT_EVENT : records
    OWNER ||--o{ IDEMPOTENCY : scopes
    OWNER o|--o{ OAUTH_FLOW : binds
    OWNER ||--o{ CONNECTION : authorizes
    CONNECTION ||--o| SYNC_STATE : checkpoints
    CONNECTION ||--o{ INGEST_KEY : deduplicates
    INGEST_KEY ||--o| REVIEW_ITEM : proposes
    APPLICATION o|--o{ REVIEW_ITEM : possible_target
    CONNECTION ||--o{ CALENDAR_INTENT : scopes
    OWNER ||--o{ JOB : queues
    CALENDAR_INTENT o|--o{ JOB : dispatches
```

Owner, session, company, contact, application, application-contact, task, activity, audit and idempotency are Phase 1. `OAUTH_FLOW` also supports login (owner FK can be null until verified; flow is bound to pre-login browser and configured policy). Connections, cursor, review, intent and general job tables are later additive, not empty MVP scaffolding.

| Entity set | Columns/constraints and index intent |
|---|---|
| `owner`, `session`, `oauth_flow` | Singleton owner row (`singleton` checked true + unique); unique normalized issuer/case-sensitive subject; IANA zone validated by app. Sessions: unique token digest, owner FK, CSRF binding, idle/absolute TTL and revocation; expiry index. OAuth flows: unique state digest, binding/intent, encrypted PKCE verifier, nonce digest, expiry and consume-once timestamp; expiry index, no callback query persistence. |
| `company`, `contact`, `application` | UUID PKs, owner FK, composite unique `(owner_id,id)` and same-owner composite FKs; `version >= 1`, timestamps and `archived_at`. Required company on application; optional affiliation on contact. Application stage check, nonempty role/company/contact names; SQL lengths where feasible. Index `(owner_id,stage,updated_at DESC,id DESC)` and `(owner_id,company_id,updated_at DESC,id DESC)` for active applications; index FK sides and active company/contact sort. Duplicates of company/role are not prohibited. |
| `application_contact`, `task` | Unique `(owner_id,application_id,contact_id)` with same-owner FKs and reverse contact index. Optional task application FK; `due_date` XOR `due_at` or both null; completion expressed by nullable `completed_at`. Open-task partial indexes on due date/timestamp and application FK with ID tie-break. Archived links remain readable. Reject new links to archived parents by checking under row locks (archive paths lock the same parent rows); use fixed lock order. |
| `activity`, `audit_event`, `idempotency` | Activity FK to application, actor kind, event type, server time, coarse stage values or field-name set; list index `(owner_id,application_id,occurred_at DESC,id DESC)`. Audit separately allowlisted action/outcome/time/correlation; no freeform payload. Append-only privileges for normal writes; dedicated retention/purge role. Idempotency unique `(owner_id,operation,key_digest)`, canonical request fingerprint (keyed digest), compact result pointer/outcome, indexed expiry. |
| Later `connection`, `sync_state`, `ingest_key`, `review_item` | Connection unique `(owner_id,provider,purpose)` with subject binding, generation and encrypted token envelope/key version (or bot metadata only). Sync-state PK/FK per connection; checkpoint opaque text, lease/fence and phase. Unique ingest message key per connection (keyed digest of opaque provider ID; raw ID only in short-lived encrypted proposal if needed). Review unique per processed message; status/version/ruleset/reason code + optional target revision; partial pending index. Same-owner FKs apply throughout. |
| Later `calendar_intent`, `job` | Intent has owner, connection, frozen payload/hash, confirmation/expiry, generation and remote ID; unique remote event ID per dedicated calendar/connection and operation key. Job has namespaced unique dedupe key, kind, state, attempt, `available_at`, lease/fence and payload references, no free text; due partial index, drain/dead-letter states. |

FKs default to restrict hard delete; authorized purge explicitly deletes dependents, removes references or rejects if dependencies must survive, never surprises users with implicit bulk deletion. Retain CRM until owner purge; ordinary archive is reversible. Keep minimal application events with their record; proposed security audit 90 days, service logs 14 days, OAuth transient rows 10 minutes, expired sessions at most one day after expiry, idempotency 24 hours; rule/classification metadata and backups follow [integration retention](security-integrations.md). These are policy proposals, not configured TTLs.

## Transaction and operational boundaries

1. Each domain command validates authorization/input, locks or compare-and-swaps records, writes domain state, appends safe activity/audit, and commits together with idempotency and any job enqueue. Version changes are named, not driven by background sync. Link and linked-task history is committed to the correct application(s); if a task moves between applications record separate minimal unlink/link events. Never hold a DB transaction open for remote I/O.
2. Worker claims ready job/connection lease in a short locking transaction (e.g. `FOR UPDATE SKIP LOCKED` for job claim); external I/O outside transaction; result transaction checks generation and fence, commits dedupe/upserts and outcome. Bounded backoff with jitter/rate limit; exhausted work surfaces an owner-visible status, not silent drop. Recover expired leases; jobs and callbacks use explicit business idempotency because delivery is at least once. Worker/bot disabled in Phase 1 except explicitly approved maintenance implementation. Avoid app replicas running an independent scheduler.
3. Gmail baseline and history checkpoint are not advanced until durable corresponding processing; page writes are replay-safe and only terminal history commits the cursor. Calendar inserts have a separate review/confirmation, outbox, and read-back reconciliation boundary; unknown state is surfaced rather than repeating an ambiguous write. Details in [integration plan](security-integrations.md).
4. Alembic immutable migration chain; use dedicated one-shot migrator role with advisory serialization and readiness requiring expected revision. Review generated SQL; test empty → head and previous release+seed → head; additive expand/backfill/validate/contract for breaking changes, maintenance downtime acceptable. Roll back app only against compatible schema; otherwise restore prior verified backup or roll forward. No migrations via application startup.
5. Proposed nightly encrypted backup to separate access-controlled storage (PostgreSQL dump, schema version/checksum, no reusable session/grant/job state in normal application backups, encryption key stored separately). Retain 14 days; demo never shares targets. Proposed RPO ≤24h, RTO ≤4h; prove on isolated synthetic fixture: verify checksum, restore into clean DB with outbound blocked, apply purge ledger and schema if needed, check row counts/FKs/security invariants, run manual capture/Today/history smoke test, and time it. Never restart integration dispatch from restored queues; require fresh credentials and explicit re-enable. Record drill evidence; investigate any invalid or missing backup before launch.

## Decisions before the affected build

- **A0-D1:** Contract owner to approve sort keys, referential archive semantics and form/board pagination with `design.md`; choose stable cursor ordering over convenience of bulk loads. Gate: compare fixtures for board/table/Today.
- **A0-D2:** Ops to approve ingress and SLO/RPO/RTO on the actual host; test backup & restore on synthetic data before private launch, or do not enable. Prefer simpler single host to HA until recovery targets show a gap.
- **A0-D3:** Backend owner to choose driver packaging/lock after compatibility and advisories, balancing binary convenience against package provenance and OS-patched dependency ownership. Establish migration privilege and job-role matrix before implementation.

## Sources
1. [PostgreSQL versioning policy](https://www.postgresql.org/support/versioning/)
2. [Python release status](https://devguide.python.org/versions/?highlight=End-of-life)
3. [FastAPI release notes](https://fastapi.tiangolo.com/release-notes/)
4. [Pydantic V2 migration guide](https://pydantic.dev/docs/validation/latest/get-started/migration/)
5. [SQLAlchemy 2.0 documentation](https://docs.sqlalchemy.org/en/20/)
6. [Alembic changelog](https://alembic.sqlalchemy.org/en/latest/changelog.html)
7. [APScheduler 3.x FAQ](https://apscheduler.readthedocs.io/en/3.x/faq.html)
8. [Psycopg project release metadata](https://pypi.org/project/psycopg/)
9. [Telethon stable sign-in](https://docs.telethon.dev/en/stable/basic/signing-in.html)
