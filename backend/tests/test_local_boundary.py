from fastapi.testclient import TestClient

from careersync.api import create_app


def test_cross_origin_browser_cannot_write():
    with TestClient(create_app("postgresql+psycopg://localhost/careersync")) as client:
        result = client.post(
            "/api/v1/companies",
            json={"name": "Fictional"},
            headers={"Origin": "https://fictional.invalid"},
        )
        assert result.status_code == 403
        assert result.json()["error"]["code"] == "forbidden"


def test_request_body_is_bounded():
    with TestClient(create_app("postgresql+psycopg://localhost/careersync")) as client:
        result = client.post("/api/v1/companies", json={"name": "x" * 33000})
        assert result.status_code == 413
        assert result.json()["error"]["code"] == "payload_too_large"


def test_docs_expose_api_contract():
    with TestClient(create_app("postgresql+psycopg://localhost/careersync")) as client:
        paths = client.get("/openapi.json").json()["paths"]
        assert "/api/v1/today" in paths
        assert "/api/v1/applications/{id}/tasks/{task_id}" in paths
        for path in ("/docs", "/redoc"):
            assert client.get(path).status_code == 404
