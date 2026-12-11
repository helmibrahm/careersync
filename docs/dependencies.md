# Dependency decisions

## Phase 1.1 backend

Runtime: Python 3.14.9, FastAPI 0.166.0, Pydantic 2.14.4, SQLAlchemy 2.0.59, Alembic 1.20.1, psycopg 3.3.10 and Uvicorn 0.56.0. Runtime and development wheel sets, including transitives, are pinned with PyPI release hashes in `backend/requirements.lock` and `backend/requirements-dev.lock`. Compose pins the Python and PostgreSQL 18.7 images by manifest digest. Verify hashes with `pip install --require-hashes`; re-resolve and audit deliberately when upgrading. The native PostgreSQL 18.7 run was followed by a successful Docker Desktop acceptance run: the pinned Linux image built, both services became healthy, and API read-back matched after restarting both containers with the same named volume.

## Phase 0 frontend

The frontend manifest and lockfile under `web/` are the exact selections. Verified direct package engines and peers against npm's registry before installation, then installed with `--engine-strict` on Windows, Node 24.11.1 and npm 11.7.0. Prototype runtime uses React 19, Redux Toolkit 2 with RTK Query, TanStack React Table 8, Radix Dialog and Dropdown Menu, Lucide and local Geist (OFL-1.1). Vite 8 and Tailwind 4 compose the frontend build. Vitest 5, Testing Library and Playwright cover behavior; ESLint and Prettier support consistency.

Compatibility constraints matter more than latest tags: TypeScript 6 is intentional because the selected typescript-eslint peer range excludes TypeScript 7; jsdom 29 is intentional because jsdom 31 requires Node 24.15 or later on the Node 24 line. TanStack Table 8 uses the established `useReactTable` adapter for this prototype; evaluate migration separately rather than coupling it to Phase 0. Pin Node types to the runtime major. Prefer current patched Node 24 releases for later development; the prototype host was not upgraded or reconfigured. Local Chrome can run browser checks via Playwright; a Playwright-managed Chromium is the portable fallback. No hosted CD, external fonts, analytics, AI SDK or extra datastore is needed.

Future provider dependencies remain candidates; see [architecture](architecture.md) and [integration gates](security-integrations.md).
