import os
from time import time
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete, select, update
from sqlalchemy.orm import Session
from test_private_boundary import ORIGIN
from test_private_boundary import private_env as private_env

from careersync import google_identity as google
from careersync.api import local_app
from careersync.auth import FLOW_COOKIE, SESSION_COOKIE
from careersync.identity_models import (
    AuthAudit,
    AuthQuota,
    BrowserSession,
    OAuthFlow,
    Owner,
)
from careersync.owner_admin import bind_owner

BASE = "/api/v1"
OWNER = "synthetic-approved-subject"


@pytest.fixture
def private(private_env, monkeypatch):
    url = os.getenv("CAREERSYNC_TEST_DATABASE_URL")
    if not url:
        pytest.skip("PostgreSQL integration URL not set")
    monkeypatch.setenv("CAREERSYNC_DATABASE_URL", url)
    engine = create_engine(url, hide_parameters=True)
    try:
        with Session(engine) as db, db.begin():
            bind_owner(
                db,
                OWNER,
                replace=db.scalar(select(Owner.id).where(Owner.kind == "private"))
                is not None,
            )
            db.execute(delete(AuthQuota))
        with TestClient(local_app(), base_url=ORIGIN, follow_redirects=False) as http:
            yield http, engine
    finally:
        engine.dispose()


def begin(http):
    start = http.post(f"{BASE}/auth/login", headers={"Origin": ORIGIN})
    assert start.status_code == 303
    assert start.headers["referrer-policy"] == "no-referrer"
    url = urlsplit(start.headers["location"])
    assert url.hostname == "accounts.google.com"
    query = {key: values[0] for key, values in parse_qs(url.query).items()}
    assert query["scope"].split() == ["openid", "email"]
    assert query["redirect_uri"] == f"{ORIGIN}{BASE}/auth/callback"
    assert query["response_type"] == "code"
    assert query["code_challenge_method"] == "S256"
    assert query["access_type"] == "online"
    assert (
        "Secure" in start.headers["set-cookie"]
        and "HttpOnly" in start.headers["set-cookie"]
        and "SameSite=lax" in start.headers["set-cookie"]
    )
    return query


def fixture_exchange(monkeypatch, query, **overrides):
    now = int(time())
    claims = (
        dict(
            iss="https://accounts.google.com",
            aud=query["client_id"],
            sub=OWNER,
            nonce=query["nonce"],
            iat=now - 1,
            exp=now + 300,
        )
        | overrides
    )

    def exchange(settings, code, verifier):
        import base64
        import hashlib

        assert code == "fictional-code"
        assert query["code_challenge"] == base64.urlsafe_b64encode(
            hashlib.sha256(verifier.encode()).digest()
        ).decode().rstrip("=")
        assert settings.client_id == query["client_id"]
        return claims

    monkeypatch.setattr(google, "exchange", exchange)


def callback(http, state):
    return http.get(
        f"{BASE}/auth/callback",
        params={
            "code": "fictional-code",
            "state": state,
            "next": "https://untrusted.invalid",
        },
    )


def sign_in(http, monkeypatch):
    query = begin(http)
    fixture_exchange(monkeypatch, query)
    result = callback(http, query["state"])
    assert result.headers["location"] == "/"
    return http.get(f"{BASE}/session").json()


@pytest.mark.parametrize(
    "override",
    [
        {"sub": "synthetic-other-subject", "email": "same@example.invalid"},
        {"iss": "https://untrusted.invalid"},
        {"aud": "wrong-client"},
        {"nonce": "x" * 43},
        {"exp": 1},
        {"azp": "wrong-party"},
        {"sub": None},
    ],
)
def test_rejects_unauthorised_or_invalid_claims(private, monkeypatch, override):
    http, _ = private
    query = begin(http)
    fixture_exchange(monkeypatch, query, **override)
    assert callback(http, query["state"]).headers["location"] == "/?signin=denied"
    assert http.get(f"{BASE}/session").status_code == 401
    assert SESSION_COOKIE not in http.cookies


def test_flow_requires_matching_state_cookie_and_cannot_be_replayed(
    private, monkeypatch
):
    http, _ = private
    query = begin(http)
    calls = []
    fixture_exchange(monkeypatch, query)
    exchange = google.exchange

    def counted(*args):
        calls.append(True)
        return exchange(*args)

    monkeypatch.setattr(google, "exchange", counted)
    assert callback(http, "x" * 43).headers["location"] == "/?signin=denied"
    token = http.cookies.get(FLOW_COOKIE)
    http.cookies.clear()
    assert callback(http, query["state"]).headers["location"] == "/?signin=denied"
    http.cookies.set(FLOW_COOKIE, token)
    assert callback(http, query["state"]).headers["location"] == "/"
    http.cookies.set(FLOW_COOKIE, token)
    assert callback(http, query["state"]).headers["location"] == "/?signin=denied"
    assert calls == [True]


def test_session_rotation_csrf_logout_and_expiry(private, monkeypatch):
    http, engine = private
    http.cookies.set(SESSION_COOKIE, "z" * 43)
    session = sign_in(http, monkeypatch)
    cookie = http.cookies.get(SESSION_COOKIE, domain=http.base_url.host)
    http.cookies.clear()
    assert cookie and cookie != "z" * 43
    http.cookies.set(SESSION_COOKIE, cookie, domain=http.base_url.host)
    assert session["account"] == "Google owner"
    path = f"{BASE}/companies"
    assert http.post(path, json={"name": "Safe"}).status_code == 403
    assert (
        http.post(path, headers={"Origin": ORIGIN}, json={"name": "Safe"}).status_code
        == 403
    )
    headers = {"Origin": ORIGIN, "X-CSRF-Token": session["csrf_token"]}
    assert http.post(path, headers=headers, json={"name": "Safe"}).status_code == 201
    assert (
        http.post(f"{BASE}/auth/logout", headers={"Origin": ORIGIN}).status_code == 403
    )
    rotated = sign_in(http, monkeypatch)
    rotated_cookie = http.cookies.get(SESSION_COOKIE)
    assert rotated_cookie != cookie and rotated["csrf_token"] != session["csrf_token"]
    http.cookies.set(SESSION_COOKIE, cookie, domain=http.base_url.host)
    assert http.get(f"{BASE}/session").status_code == 401
    http.cookies.set(SESSION_COOKIE, rotated_cookie, domain=http.base_url.host)
    assert http.post(f"{BASE}/auth/logout", headers=headers).status_code == 403
    headers["X-CSRF-Token"] = rotated["csrf_token"]
    assert http.post(f"{BASE}/auth/logout", headers=headers).status_code == 204
    http.cookies.set(SESSION_COOKIE, rotated_cookie, domain=http.base_url.host)
    assert http.get(f"{BASE}/session").status_code == 401
    sign_in(http, monkeypatch)
    with Session(engine) as db, db.begin():
        db.execute(update(BrowserSession).values(idle_until="2001-01-01T00:00:00Z"))
    assert http.get(f"{BASE}/today").status_code == 401


def test_owner_recovery_invalidates_old_sessions_and_flows(private, monkeypatch):
    http, engine = private
    sign_in(http, monkeypatch)
    prior = begin(http)
    with Session(engine) as db, db.begin():
        bind_owner(db, "synthetic-replacement", replace=True)
        assert not db.scalars(select(OAuthFlow)).all()
        assert "owner_replaced" in db.scalars(select(AuthAudit.action)).all()
    assert http.get(f"{BASE}/session").status_code == 401
    fixture_exchange(monkeypatch, prior)
    assert callback(http, prior["state"]).headers["location"] == "/?signin=denied"
    fresh = begin(http)
    fixture_exchange(monkeypatch, fresh)
    assert callback(http, fresh["state"]).headers["location"] == "/?signin=denied"
    fresh = begin(http)
    fixture_exchange(monkeypatch, fresh, sub="synthetic-replacement")
    assert callback(http, fresh["state"]).headers["location"] == "/"


def test_private_and_local_records_are_isolated(private, client, monkeypatch):
    http, _ = private
    local_app_record = client.post(
        f"{BASE}/applications",
        json={
            "role_title": "Fictional local role",
            "company_name": "Paper Labs",
            "initial_task": {"title": "Local follow-up", "due_date": "2000-01-01"},
        },
    )
    assert local_app_record.status_code == 201
    local_record = local_app_record.json()
    path = f"{BASE}/applications/{local_record['id']}"
    assert http.get(f"{path}/hub").status_code == 401
    headers = {
        "Origin": ORIGIN,
        "X-CSRF-Token": sign_in(http, monkeypatch)["csrf_token"],
    }
    assert (
        http.put(
            f"{path}/hub/preparation",
            headers=headers | {"If-Match": local_app_record.headers["etag"]},
            json={"notes": "fictional"},
        ).status_code
        == 404
    )
    for endpoint in (
        path,
        f"{path}/history",
        f"{path}/next-action",
        f"{path}/hub",
        f"{path}/tasks/{local_record['tasks'][0]['id']}",
        f"{BASE}/companies/{local_record['company']['id']}",
    ):
        assert http.get(endpoint).status_code == 404
    assert (
        http.patch(
            path,
            headers=headers | {"If-Match": local_app_record.headers["etag"]},
            json={"stage": "offered"},
        ).status_code
        == 404
    )
    assert (
        http.post(
            f"{BASE}/applications",
            headers=headers,
            json={
                "role_title": "Cross-owner link",
                "company_id": local_record["company"]["id"],
            },
        ).status_code
        == 404
    )
    assert all(
        row["id"] != local_record["id"]
        for row in http.get(f"{BASE}/applications").json()["items"]
    )
    assert all(
        task["id"] != local_record["tasks"][0]["id"]
        for task in http.get(f"{BASE}/today").json()["overdue"]
    )
    created = http.post(
        f"{BASE}/applications",
        headers=headers,
        json={"role_title": "Fictional private role", "company_name": "Cardboard Labs"},
    )
    assert created.status_code == 201
    assert client.get(created.headers["location"]).status_code == 404
    assert client.get(f"{BASE}/session").status_code == 404


def test_auth_rate_limit_is_shared_in_database(private):
    http, engine = private
    from datetime import UTC, datetime

    with Session(engine) as db, db.begin():
        db.add(
            AuthQuota(
                name="login", bucket=int(datetime.now(UTC).timestamp()) // 60, count=20
            )
        )
    assert (
        http.post(f"{BASE}/auth/login", headers={"Origin": ORIGIN}).status_code == 429
    )


def test_invalid_callbacks_do_not_spend_the_valid_flow_budget(private, monkeypatch):
    http, engine = private
    from datetime import UTC, datetime

    query = begin(http)
    fixture_exchange(monkeypatch, query)
    with Session(engine) as db, db.begin():
        db.add_all(
            [
                AuthQuota(
                    name="bad_callback",
                    bucket=int(datetime.now(UTC).timestamp()) // 60,
                    count=120,
                ),
                AuthQuota(
                    name="exchange",
                    bucket=int(datetime.now(UTC).timestamp()) // 60,
                    count=59,
                ),
            ]
        )
    assert callback(http, "x" * 43).status_code == 429
    assert callback(http, query["state"]).headers["location"] == "/"


def test_rate_limited_matched_flow_can_be_retried(private, monkeypatch):
    http, engine = private
    from datetime import UTC, datetime

    query = begin(http)
    fixture_exchange(monkeypatch, query)
    with Session(engine) as db, db.begin():
        db.add(
            AuthQuota(
                name="exchange",
                bucket=int(datetime.now(UTC).timestamp()) // 60,
                count=60,
            )
        )
    assert callback(http, query["state"]).status_code == 429
    assert FLOW_COOKIE in http.cookies
    with Session(engine) as db, db.begin():
        db.execute(delete(AuthQuota).where(AuthQuota.name == "exchange"))
    assert callback(http, query["state"]).headers["location"] == "/"


def test_cv_routes_require_a_session_and_do_not_expose_loopback_versions(
    private, client, monkeypatch
):
    from uuid import uuid4

    http, _ = private
    path = f"{BASE}/cv-versions"
    assert http.get(path).status_code == 401
    local = client.post(
        path, json={"name": "Fictional loopback", "label": "v1", "category": "General"}
    )
    assert local.status_code == 201
    local_cv = local.json()
    csrf = sign_in(http, monkeypatch)["csrf_token"]
    headers = {"Origin": ORIGIN, "X-CSRF-Token": csrf}
    assert http.get(path + "/" + local_cv["id"]).status_code == 404
    assert http.get(path + "/" + local_cv["id"] + "/applications").status_code == 404
    assert (
        http.patch(
            path + "/" + local_cv["id"],
            json={"retired": True},
            headers={**headers, "If-Match": local.headers["etag"]},
        ).status_code
        == 404
    )
    private_cv = http.post(
        path,
        json={"name": "Fictional private", "label": "v1", "category": "General"},
        headers=headers,
    )
    assert private_cv.status_code == 201
    assert client.get(path + "/" + private_cv.json()["id"]).status_code == 404
    draft = {
        "id": str(uuid4()),
        "cv_version_id": local_cv["id"],
        "cv_revision": local_cv["version"],
        "submitted_on": "2026-12-10",
    }
    app = http.post(
        f"{BASE}/applications",
        json={"company_name": "Fictional Orbit", "role_title": "Engineer"},
        headers=headers,
    )
    assert app.status_code == 201
    assert (
        http.post(
            app.headers["location"] + "/cv-submissions",
            json=draft,
            headers={**headers, "If-Match": app.headers["etag"]},
        ).status_code
        == 404
    )
    assert client.get(app.headers["location"] + "/cv-submissions").status_code == 404
