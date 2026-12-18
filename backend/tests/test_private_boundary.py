import pytest
from fastapi.testclient import TestClient

from careersync import api
from careersync.api import local_app


def test_production_runtime_refuses_development_mode(private_env, monkeypatch):
    monkeypatch.setenv("CAREERSYNC_ENV", "local-development")
    with pytest.raises(RuntimeError, match="requires private mode"):
        api.production_app()


def test_production_runtime_requires_file_database_password(private_env):
    with pytest.raises(RuntimeError, match="production database configuration"):
        api.production_app()


def test_production_routes_disable_gmail_and_keep_private_boundary(
    private_env, monkeypatch, tmp_path
):
    monkeypatch.delenv("CAREERSYNC_DATABASE_URL")
    monkeypatch.setenv("CAREERSYNC_DATABASE_USER", "careersync_app")
    for name, content in {
        "DATABASE_PASSWORD": "b1" * 24,
        "GOOGLE_CLIENT_SECRET": "fictional-google-secret-for-testing",
        "AUTH_KEY": bytes(range(32)).hex(),
    }.items():
        monkeypatch.delenv(f"CAREERSYNC_{name}", raising=False)
        path = tmp_path / name
        path.write_text(content, encoding="ascii")
        monkeypatch.setenv(f"CAREERSYNC_{name}_FILE", str(path))
    with TestClient(api.production_app(), base_url=ORIGIN) as http:
        assert http.get("/api/v1/applications").status_code == 401
        assert http.get("/api/v1/gmail/review").status_code == 404
        assert (
            http.post(
                "/api/v1/gmail/fixture-sync", headers={"Origin": ORIGIN}, json={}
            ).status_code
            == 404
        )
        assert http.get("/openapi.json").status_code == 404
        assert http.get("http://private.careersync.invalid/health").status_code == 403
        assert (
            http.post(
                "/api/v1/auth/login", content=[b"x" * 20000, b"y" * 20000]
            ).status_code
            == 413
        )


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
