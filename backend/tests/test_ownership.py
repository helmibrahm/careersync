from uuid import uuid4

from careersync.models import Company
from careersync.repository import CRMRepository


def test_repository_never_returns_company_outside_actor_scope(client):
    created = client.post("/api/v1/companies", json={"name": f"Fictional {uuid4()}"})
    assert created.status_code == 201
    from os import environ
    from uuid import UUID

    from sqlalchemy import create_engine
    from sqlalchemy.orm import Session

    engine = create_engine(environ["CAREERSYNC_TEST_DATABASE_URL"])
    try:
        with Session(engine) as session:
            company = session.get(Company, UUID(created.json()["id"]))
            assert company is not None
            assert CRMRepository(session, uuid4()).company(company.id) is None
    finally:
        engine.dispose()
