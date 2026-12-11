from datetime import UTC, datetime
from uuid import uuid4

from fastapi.testclient import TestClient


def test_health_without_database():
    from careersync.api import create_app

    app = create_app("postgresql+psycopg://localhost/careersync")
    with TestClient(app) as client:
        assert client.get("/health").json() == {"status": "ok"}


def test_persistent_workflow_and_stale_task(client):
    root = "/api/v1"
    company = client.post(f"{root}/companies", json={"name": f"Fictional {uuid4()}"})
    assert company.status_code == 201
    assert client.get(company.headers["location"]).json() == company.json()
    app = client.post(
        f"{root}/applications",
        json={"company_id": company.json()["id"], "role_title": "Synthetic Engineer"},
    )
    assert app.status_code == 201
    path = app.headers["location"]
    high = client.post(
        f"{path}/tasks",
        json={
            "title": "Priority follow-up",
            "priority": "high",
            "due_date": "2000-01-01",
        },
    )
    normal = client.post(
        f"{path}/tasks", json={"title": "Second follow-up", "due_date": "1999-12-31"}
    )
    assert high.status_code == normal.status_code == 201
    assert client.get(f"{path}/next-action").json()["id"] == high.json()["id"]
    due = client.get(f"{root}/today").json()["overdue"]
    assert (
        next(row for row in due if row["application_id"] == app.json()["id"])["id"]
        == high.json()["id"]
    )
    moved = client.patch(
        path,
        json={"stage": "interviewing"},
        headers={"If-Match": client.get(path).headers["etag"]},
    )
    assert moved.status_code == 200
    assert {task["id"]: task for task in moved.json()["tasks"]} == {
        task.json()["id"]: task.json() for task in (high, normal)
    }
    task_path = high.headers["location"]
    done = client.patch(
        task_path, json={"completed": True}, headers={"If-Match": high.headers["etag"]}
    )
    assert done.status_code == 200
    assert (
        client.patch(
            task_path,
            json={"title": "Stale edit"},
            headers={"If-Match": high.headers["etag"]},
        ).status_code
        == 412
    )
    assert client.get(f"{path}/next-action").json() == normal.json()
    history = client.get(f"{path}/history").json()["items"]
    assert [event["type"] for event in history][:2] == [
        "task_completed",
        "stage_changed",
    ]
    assert client.get(path).json()["stage"] == "interviewing"


def test_invalid_payload_is_redacted(client):
    response = client.post(
        "/api/v1/companies", json={"name": " ", "extra": "do-not-echo"}
    )
    assert response.status_code == 422
    assert "do-not-echo" not in response.text
    assert response.json()["error"]["code"] == "invalid_field"


def test_timed_deadline_validation_and_worklist(client, monkeypatch):
    monkeypatch.setattr(
        "careersync.service.utc_now", lambda: datetime(2026, 12, 12, 7, tzinfo=UTC)
    )
    app = client.post(
        "/api/v1/applications",
        json={"company_name": "Fictional Clock", "role_title": "Tester"},
    )
    path = app.headers["location"]
    for invalid in ("9999-12-31T17:00:00Z", "2026-12-12T06:00:00", 1):
        assert (
            client.post(
                f"{path}/tasks", json={"title": "Elapsed", "due_at": invalid}
            ).status_code
            == 422
        )
    task = client.post(
        f"{path}/tasks", json={"title": "Elapsed", "due_at": "2026-12-12T06:00:00Z"}
    )
    assert task.status_code == 201
    assert (
        client.patch(
            task.headers["location"],
            json={"due_date": "0001-01-01", "due_at": None},
            headers={"If-Match": task.headers["etag"]},
        ).status_code
        == 422
    )
    queue = client.get("/api/v1/today").json()
    assert any(item["id"] == task.json()["id"] for item in queue["overdue"])


def test_task_updates_application_etag(client):
    app = client.post(
        "/api/v1/applications",
        json={"company_name": "Fictional Version", "role_title": "Tester"},
    )
    path = app.headers["location"]
    task = client.post(f"{path}/tasks", json={"title": "Versioned follow-up"})
    latest = client.get(path)
    assert latest.headers["etag"] != app.headers["etag"]
    assert (
        client.patch(
            path, json={"stage": "applied"}, headers={"If-Match": app.headers["etag"]}
        ).status_code
        == 412
    )
    done = client.patch(
        task.headers["location"],
        json={"completed": True},
        headers={"If-Match": task.headers["etag"]},
    )
    assert done.status_code == 200
    assert client.get(path).headers["etag"] != latest.headers["etag"]
