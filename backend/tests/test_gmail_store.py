import os
from datetime import UTC, datetime, timedelta
from importlib import import_module
from uuid import uuid4

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from careersync.gmail_classification import Classification
from careersync.identity_models import Owner, User


@pytest.fixture
def gmail_db():
    from sqlalchemy import create_engine

    url = os.getenv("CAREERSYNC_TEST_DATABASE_URL")
    if not url:
        pytest.skip("PostgreSQL integration URL not set")
    engine = create_engine(url)
    try:
        with engine.connect() as conn:
            transaction = conn.begin()
            try:
                with Session(conn) as db:
                    owner = db.scalar(select(Owner).where(Owner.kind == "private"))
                    if owner is None:
                        user = User(id=uuid4(), subject=f"fiction-{uuid4()}")
                        db.add(user)
                        db.flush()
                        owner = Owner(id=uuid4(), kind="private", user_id=user.id)
                        db.add(owner)
                        db.flush()
                    yield db, owner.id
            finally:
                if transaction.is_active:
                    transaction.rollback()
    finally:
        engine.dispose()


def test_postgres_dedup_preserves_review_and_scopes_reads(gmail_db):
    sync = import_module("careersync.gmail_sync")
    store = import_module("careersync.gmail_store")
    db, owner = gmail_db
    other = db.scalar(select(Owner.id).where(Owner.kind == "local"))
    repo = store.GmailStore(db, owner)
    now = datetime.now(UTC)
    draft = sync.Proposal(
        "fixture-message",
        "fixture-thread",
        now,
        "incoming",
        Classification(
            "application_confirmation", company="Fable Data", position="Engineer"
        ),
    )
    result = sync.Collection("fixture-checkpoint-1", (draft,), (), False)
    assert repo.apply(None, result, now=now) == 1
    assert repo.checkpoint() == "fixture-checkpoint-1"
    row = repo.items()[0]
    assert row.details["position"] == "Engineer"
    assert store.GmailStore(db, other).item(row.id) is None
    assert repo.resolve(row.id, "dismissed", now=now)
    assert (
        repo.apply(
            result.checkpoint,
            sync.Collection("fixture-checkpoint-2", (draft,), (), False),
            now=now,
        )
        == 0
    )
    assert len(repo.items()) == 1
    assert repo.item(row.id).status == "dismissed"
    assert not repo.resolve(row.id, "approved", now=now)
    assert repo.checkpoint() == "fixture-checkpoint-2"


def test_stale_publish_does_not_replace_checkpoint(gmail_db):
    sync = import_module("careersync.gmail_sync")
    store = import_module("careersync.gmail_store")
    db, owner = gmail_db
    repo = store.GmailStore(db, owner)
    now = datetime.now(UTC)
    repo.apply(None, sync.Collection("one", (), (), False), now=now)
    with pytest.raises(store.StaleSync):
        repo.apply(None, sync.Collection("two", (), (), False), now=now)
    assert repo.checkpoint() == "one"


def test_expired_pending_and_deleted_records_are_not_visible(gmail_db):
    sync = import_module("careersync.gmail_sync")
    store = import_module("careersync.gmail_store")
    db, owner = gmail_db
    repo = store.GmailStore(db, owner)
    now = datetime.now(UTC)
    draft = sync.Proposal(
        "expiry-fixture",
        "thread",
        now - timedelta(days=1),
        "incoming",
        Classification("ambiguous"),
    )
    other = sync.Proposal(
        "deleted-fixture", "thread", now, "incoming", Classification("ambiguous")
    )
    repo.apply(None, sync.Collection("one", (draft, other), (), False), now=now)
    repo.apply(
        "one",
        sync.Collection("two", (), (other.message_id,), False),
        now=now + timedelta(days=30),
    )
    assert repo.items() == []
