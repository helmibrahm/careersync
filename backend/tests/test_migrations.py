import os
from datetime import timedelta
from types import SimpleNamespace
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, make_url, text
from sqlalchemy.orm import Session

from careersync.models import utc_now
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
            == "0008_cv_versions"
        )


def test_expired_fixture_decision_cannot_be_replayed(migrated_database, monkeypatch):
    from fastapi.testclient import TestClient

    from careersync import gmail_api
    from careersync.api import create_app

    command.upgrade(Config("alembic.ini"), "head")
    clock = utc_now()
    monkeypatch.setattr(gmail_api, "utc_now", lambda: clock)
    with TestClient(create_app(migrated_database.url)) as local:

        def sync():
            return local.post("/api/v1/gmail/fixture-sync", json={}).json()

        assert sync()["added"] == 6
        item = local.get("/api/v1/gmail/review").json()["items"][0]
        assert (
            local.patch(
                f"/api/v1/gmail/review/{item['id']}", json={"decision": "dismissed"}
            ).status_code
            == 204
        )
        clock += timedelta(days=31)
        assert sync()["added"] == 0
        with migrated_database.begin() as db:
            db.execute(text("UPDATE gmail_sync_state SET checkpoint = 'expired'"))
        assert sync() == {"added": 0, "recovered": True}
        with migrated_database.connect() as db:
            assert db.scalar(text("SELECT count(*) FROM gmail_review")) == 0


def test_gmail_owner_serialization_does_not_block_crm_foreign_keys(migrated_database):
    from concurrent.futures import ThreadPoolExecutor

    from careersync.gmail_store import GmailStore

    command.upgrade(Config("alembic.ini"), "head")
    with migrated_database.connect() as connection:
        owner = connection.scalar(text("SELECT id FROM owners WHERE kind = 'local'"))

    def insert_manual_company():
        with migrated_database.begin() as conn:
            conn.execute(text("SET LOCAL lock_timeout = '750ms'"))
            conn.execute(
                text(
                    "INSERT INTO companies (id, owner_id, name, created_at, updated_at) VALUES (:id, :owner, 'Concurrent Example', now(), now())"
                ),
                {"id": uuid4(), "owner": owner},
            )

    with Session(migrated_database) as db, db.begin():
        GmailStore(db, owner).lock_owner()
        with ThreadPoolExecutor(max_workers=1) as pool:
            pool.submit(insert_manual_company).result(timeout=5)


def test_loopback_gmail_fixture_review_and_private_auth_boundary(migrated_database):
    from fastapi.testclient import TestClient

    from careersync.api import create_app
    from careersync.auth_config import PrivateSettings

    command.upgrade(Config("alembic.ini"), "head")
    with TestClient(create_app(migrated_database.url)) as local:
        initial = local.get("/api/v1/gmail/review")
        assert initial.status_code == 200
        assert initial.json() == {"connected": False, "items": [], "last_sync_at": None}
        assert local.post("/api/v1/gmail/fixture-sync", json={}).status_code == 200
        result = local.get("/api/v1/gmail/review").json()
        assert not result["connected"] and result["last_sync_at"]
        proposal = next(
            i
            for i in result["items"]
            if i["details"]["event"] == "application_confirmation"
        )
        assert "message_id" not in proposal and "plain_text" not in proposal
        path = f"/api/v1/gmail/review/{proposal['id']}"
        assert local.patch(path, json={"decision": "dismissed"}).status_code == 204
        assert local.post("/api/v1/gmail/fixture-sync", json={}).status_code == 200
        replayed = local.get("/api/v1/gmail/review").json()["items"]
        assert len(replayed) == len(result["items"])
        assert (
            next(i for i in replayed if i["id"] == proposal["id"])["status"]
            == "dismissed"
        )
        assert local.get("/api/v1/applications").json()["items"] == []
        analyst = local.post(
            "/api/v1/applications",
            json={
                "company_name": "Fable Data",
                "role_title": "Data Analyst",
                "stage": "assessment",
            },
        ).json()
        engineer = local.post(
            "/api/v1/applications",
            json={"company_name": "Fable Data", "role_title": "Platform Engineer"},
        ).json()
        chosen = next(
            i
            for i in local.get("/api/v1/gmail/review").json()["items"]
            if i["details"]["event"] == "interview_invitation"
        )
        assert chosen["suggested_application_id"] == analyst["id"]
        path = f"/api/v1/gmail/review/{chosen['id']}"
        assert (
            local.patch(
                path,
                json={"decision": "corrected", "related_application_id": str(uuid4())},
            ).status_code
            == 404
        )
        assert (
            local.patch(
                path,
                json={
                    "decision": "corrected",
                    "related_application_id": engineer["id"],
                },
            ).status_code
            == 204
        )
        assert local.post("/api/v1/gmail/fixture-sync", json={}).json()["added"] == 0
        final = next(
            i
            for i in local.get("/api/v1/gmail/review").json()["items"]
            if i["id"] == chosen["id"]
        )
        assert (
            final["status"] == "corrected"
            and final["related_application_id"] == engineer["id"]
        )
        current = local.get(f"/api/v1/applications/{analyst['id']}").json()
        assert current["stage"] == "assessment" and current["tasks"] == []
    settings = PrivateSettings(
        "https://localhost:4443",
        "localhost",
        "synthetic.apps.googleusercontent.com",
        "synthetic",
        bytes(range(32)),
    )
    with TestClient(
        create_app(migrated_database.url, private=settings), base_url=settings.origin
    ) as private:
        assert private.get("/api/v1/gmail/review").status_code == 401
        assert (
            private.post(
                "/api/v1/gmail/fixture-sync",
                headers={"Origin": settings.origin},
                json={},
            ).status_code
            == 404
        )


def test_explicit_gmail_approval_creates_one_application_and_task(migrated_database):
    from fastapi.testclient import TestClient

    from careersync.api import create_app

    command.upgrade(Config("alembic.ini"), "head")
    with TestClient(create_app(migrated_database.url)) as local:
        assert local.post("/api/v1/gmail/fixture-sync", json={}).status_code == 200
        rows = {
            i["details"]["event"]: i
            for i in local.get("/api/v1/gmail/review").json()["items"]
        }
        confirmation = f"/api/v1/gmail/review/{rows['application_confirmation']['id']}"
        create = {"decision": "approved", "apply_to_crm": True}
        assert local.patch(confirmation, json=create).status_code == 204
        assert local.patch(confirmation, json=create).status_code == 409
        (application,) = local.get("/api/v1/applications").json()["items"]
        assert (
            application["role_title"] == "Data Analyst"
            and application["stage"] == "applied"
        )
        invite = f"/api/v1/gmail/review/{rows['interview_invitation']['id']}"
        task = {
            **create,
            "related_application_id": application["id"],
            "expected_application_version": application["version"] + 1,
        }
        assert local.patch(invite, json=task).status_code == 412
        task["expected_application_version"] = application["version"]
        assert local.patch(invite, json=task).status_code == 204
        assert local.patch(invite, json=task).status_code == 409
        assert local.post("/api/v1/gmail/fixture-sync", json={}).json()["added"] == 0
        current = local.get(f"/api/v1/applications/{application['id']}").json()
        assert current["stage"] == "applied"
        assert [item["title"] for item in current["tasks"]] == ["Prepare for interview"]


def test_interview_hub_upgrades_command_centre_task_in_place(migrated_database):
    cfg = Config("alembic.ini")
    command.upgrade(cfg, "0006_task_category")
    company, app, task = uuid4(), uuid4(), uuid4()
    owner = "00000000-0000-4000-8000-000000000001"
    with migrated_database.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO companies (id, owner_id, name, created_at, updated_at) VALUES (:id, :owner, 'Fictional Migration', now(), now())"
            ),
            {"id": company, "owner": owner},
        )
        conn.execute(
            text("""INSERT INTO applications (id, owner_id, company_id, role_title, stage, location, on_hold, archived, version, created_at, updated_at)
                     VALUES (:id, :owner, :company, 'Fictional Engineer', 'applied', '', false, false, 3, now(), now())"""),
            {"id": app, "company": company, "owner": owner},
        )
        conn.execute(
            text("""INSERT INTO tasks (id, owner_id, application_id, title, category, priority, due_at, version, created_at, updated_at)
                     VALUES (:id, :owner, :app, 'Fictional panel', 'interview', 'normal', '2040-01-01 16:01:00+00', 2, now(), now())"""),
            {"id": task, "app": app, "owner": owner},
        )
        before = conn.execute(
            text("SELECT category, title, due_at, version FROM tasks WHERE id=:id"),
            {"id": task},
        ).one()
    command.upgrade(cfg, "head")
    command.check(cfg)
    with migrated_database.connect() as conn:
        row = conn.execute(
            text(
                "SELECT category, title, due_at, version, round_details FROM tasks WHERE id=:id"
            ),
            {"id": task},
        ).one()
        assert tuple(row) == (*before, None)
        assert tuple(
            conn.execute(
                text(
                    "SELECT stage, version, job_description, interview_preparation FROM applications WHERE id=:id"
                ),
                {"id": app},
            ).one()
        ) == ("applied", 3, None, None)


def test_cv_migration_preserves_existing_crm_and_refuses_destructive_downgrade(
    migrated_database,
):
    from fastapi.testclient import TestClient

    from careersync.api import create_app

    config = Config("alembic.ini")
    command.upgrade(config, "0007_interview_hub")
    with TestClient(create_app(migrated_database.url)) as client:
        assert client.get("/ready").status_code == 503
        legacy = client.post(
            "/api/v1/applications",
            json={
                "company_name": "Fictional Orbit",
                "role_title": "Engineer",
                "stage": "applied",
            },
        )
        assert legacy.status_code == 201
        path = legacy.headers["location"]
        hub = client.get(f"{path}/hub").json()
        command.upgrade(config, "head")
        command.check(config)
        assert client.get("/ready").status_code == 200
        assert client.get(path).json() == legacy.json()
        assert client.get(f"{path}/hub").json() == hub
        assert client.get(f"{path}/cv-submissions").json()["items"] == []
        assert (
            client.post(
                "/api/v1/cv-versions",
                json={
                    "name": "Fictional CV",
                    "label": "v1",
                    "category": "Cloud Engineering",
                },
            ).status_code
            == 201
        )
    with pytest.raises(RuntimeError, match="discard saved CV versions"):
        command.downgrade(config, "0007_interview_hub")
    with migrated_database.connect() as conn:
        assert (
            conn.scalar(text("SELECT version_num FROM alembic_version"))
            == "0008_cv_versions"
        )


def test_cv_downgrade_waits_for_in_flight_insert_before_checking_data(
    migrated_database,
):
    from concurrent.futures import ThreadPoolExecutor
    from time import monotonic, sleep

    cfg = Config("alembic.ini")
    command.upgrade(cfg, "head")
    id = uuid4()
    with ThreadPoolExecutor(max_workers=1) as pool:
        with migrated_database.begin() as writer:
            writer.execute(
                text("""
                INSERT INTO cv_versions (id, owner_id, name, label, category, filename, notes, retired, version, created_at, updated_at)
                SELECT :id, id, 'Fictional concurrent CV', 'v1', 'General', '', '', false, 1, now(), now()
                FROM owners WHERE kind = 'local'
            """),
                {"id": id},
            )

            def downgrade():
                with pytest.raises(RuntimeError, match="discard saved CV versions"):
                    command.downgrade(Config("alembic.ini"), "0007_interview_hub")

            future = pool.submit(downgrade)
            end = monotonic() + 6
            with migrated_database.connect() as observer:
                while monotonic() < end and not future.done():
                    if observer.scalar(
                        text(
                            "SELECT EXISTS (SELECT 1 FROM pg_locks WHERE relation = 'cv_versions'::regclass AND mode = 'ShareRowExclusiveLock' AND NOT granted)"
                        )
                    ):
                        break
                    sleep(0.02)
                else:
                    pytest.fail(
                        "Downgrade did not take a write-blocking lock before reading CV data"
                    )
        future.result(timeout=10)
    with migrated_database.connect() as conn:
        assert conn.scalar(text("SELECT id FROM cv_versions")) == id
        assert (
            conn.scalar(text("SELECT version_num FROM alembic_version"))
            == "0008_cv_versions"
        )
