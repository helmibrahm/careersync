FROM python:3.14.9-slim-bookworm@sha256:945c2676dc2b18e0c1f16879244122c57c0ffede60006bf3df159c507a31bcae AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PYTHONPATH=/app/src
WORKDIR /app
COPY requirements.lock ./
RUN python -m pip install --no-cache-dir --require-hashes -r requirements.lock
COPY alembic.ini ./
COPY migrations ./migrations
COPY src ./src
USER 65532:65532
CMD ["python", "-m", "uvicorn", "careersync.api:local_app", "--factory", "--host", "0.0.0.0", "--port", "8000", "--no-access-log", "--no-proxy-headers", "--limit-concurrency", "32"]

FROM base AS production
CMD ["python", "-m", "uvicorn", "careersync.api:production_app", "--factory", "--host", "0.0.0.0", "--port", "8000", "--no-access-log", "--proxy-headers", "--limit-concurrency", "32", "--timeout-graceful-shutdown", "20"]

# Keep the existing local-development image as the default target.
FROM base AS development
