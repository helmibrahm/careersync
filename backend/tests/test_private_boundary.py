import pytest
from fastapi.testclient import TestClient

from careersync.api import local_app

ORIGIN = "https://private.careersync.invalid"


@pytest.fixture
def private_env(monkeypatch):
    for key, value in {
        "ENV": "private",
        "DATABASE_URL": "postgresql+psycopg://localhost/careersync",
        "AUTH_ORIGIN": ORIGIN,
        "GOOGLE_CLIENT_ID": "synthetic.apps.googleusercontent.com",
        "GOOGLE_CLIENT_SECRET": "fixture-not-a-google-credential",
        "AUTH_KEY": bytes(range(32)).hex(),
    }.items():
        monkeypatch.setenv(f"CAREERSYNC_{key}", value)


def test_missing_private_configuration_fails_closed(private_env, monkeypatch):
    monkeypatch.delenv("CAREERSYNC_GOOGLE_CLIENT_SECRET")
    with pytest.raises(RuntimeError, match="authentication configuration"):
        local_app()


def test_private_crm_rejects_anonymous_requests(private_env):
    with TestClient(local_app(), base_url=ORIGIN) as http:
        for path in ("/api/v1/today", "/api/v1/applications", "/api/v1/session"):
            response = http.get(path)
            assert response.status_code == 401
            assert response.headers["cache-control"] == "no-store"
        assert http.get("/openapi.json").status_code == 404
        assert (
            http.post("/api/v1/auth/login", headers={"Origin": "null"}).status_code
            == 403
        )


def test_private_rejects_http_origin(private_env, monkeypatch):
    monkeypatch.setenv("CAREERSYNC_AUTH_ORIGIN", "http://localhost:4178")
    with pytest.raises(RuntimeError, match="authentication configuration"):
        local_app()


def test_private_cannot_fall_back_to_local_database_settings(private_env, monkeypatch):
    monkeypatch.delenv("CAREERSYNC_DATABASE_URL")
    monkeypatch.setenv("CAREERSYNC_DB_PASSWORD", "fictional-loopback-password")
    with pytest.raises(RuntimeError, match="explicit database configuration"):
        local_app()
