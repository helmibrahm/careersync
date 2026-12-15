import os
from types import SimpleNamespace
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, make_url, text
from sqlalchemy.orm import Session

from careersync.owner_admin import bind_owner


@pytest.fixture
def migrated_database(monkeypatch):
    raw = os.getenv("CAREERSYNC_TEST_DATABASE_URL")
    if not raw:
        pytest.skip("PostgreSQL integration URL not set")
    database = "migration_test_" + uuid4().hex
    url = make_url(raw)
    admin = create_engine(url, isolation_level="AUTOCOMMIT", hide_parameters=True)
    engine = create_engine(url.set(database=database), hide_parameters=True)
    try:
        with admin.connect() as conn:
            conn.execute(text(f"CREATE DATABASE {database}"))
        monkeypatch.setenv(
            "CAREERSYNC_DATABASE_URL",
            url.set(database=database).render_as_string(hide_password=False),
        )
        yield engine
    finally:
        engine.dispose()
        with admin.connect() as conn:
            conn.execute(text(f"DROP DATABASE IF EXISTS {database}"))
        admin.dispose()


def test_migration_requires_explicit_synthetic_adoption_and_preserves_records(
    migrated_database,
    monkeypatch,
):
    cfg = Config("alembic.ini")
    command.upgrade(cfg, "0001_crm")
    record = uuid4()
    with migrated_database.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO companies (id, created_at, updated_at, name) VALUES (:id, now(), now(), 'Fictional legacy')"
            ),
            {"id": record},
        )
    with pytest.raises(RuntimeError, match="refuse automatic ownership"):
        command.upgrade(cfg, "head")
    with migrated_database.connect() as conn:
        assert (
            conn.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
            == "0001_crm"
        )
    cfg.cmd_opts = SimpleNamespace(x=["adopt_synthetic_local=yes"])
    with monkeypatch.context() as settings:
        settings.setenv("CAREERSYNC_ENV", "private")
        with pytest.raises(RuntimeError, match="forbids synthetic data adoption"):
            command.upgrade(cfg, "head")
    command.upgrade(cfg, "head")
    command.check(cfg)
    with migrated_database.connect() as conn:
        assert (
            conn.execute(
                text(
                    "SELECT name FROM companies JOIN owners ON companies.owner_id = owners.id WHERE companies.id = :id AND owners.kind = 'local'"
                ),
                {"id": record},
            ).scalar_one()
            == "Fictional legacy"
        )
    command.downgrade(cfg, "0001_crm")
    with migrated_database.connect() as conn:
        assert (
            conn.execute(
                text("SELECT name FROM companies WHERE id = :id"), {"id": record}
            ).scalar_one()
            == "Fictional legacy"
        )
    command.upgrade(cfg, "head")
    with Session(migrated_database) as db, db.begin():
        bind_owner(db, "synthetic-owner", replace=False)
    with pytest.raises(RuntimeError, match="provisioned private database"):
        command.downgrade(cfg, "0001_crm")
    with migrated_database.connect() as conn:
        assert (
            conn.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
            == "0002_identity"
        )
