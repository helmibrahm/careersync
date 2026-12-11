from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

from sqlalchemy import event
from sqlalchemy.engine import Engine

from careersync.service import CRM, Problem


def make_application(client):
    response = client.post(
        "/api/v1/applications",
        json={
            "role_title": "Fictional tester",
            "company_name": f"Paper Company {uuid4()}",
        },
    )
    assert response.status_code == 201
    return response


def test_failed_event_rolls_back_stage(client, monkeypatch):
    created = make_application(client)
    path = created.headers["location"]
    original = CRM.event

    def fail_after_flush(self, *args, **kwargs):
        original(self, *args, **kwargs)
        self.session.flush()
        raise Problem(503, "test_failure", "Synthetic transaction failure")

    monkeypatch.setattr(CRM, "event", fail_after_flush)
    response = client.patch(
        path, json={"stage": "offered"}, headers={"If-Match": created.headers["etag"]}
    )
    assert response.status_code == 503
    actual = client.get(path)
    assert actual.json()["stage"] == "interested"
    assert actual.headers["etag"] == created.headers["etag"]
    assert [row["type"] for row in client.get(f"{path}/history").json()["items"]] == [
        "application_created"
    ]


def test_competing_edits_cannot_both_use_same_task_revision(client):
    path = make_application(client).headers["location"]
    task = client.post(f"{path}/tasks", json={"title": "Fictional task"})
    url = task.headers["location"]
    assert client.patch(url, json={"title": "Missing version"}).status_code == 428
    with ThreadPoolExecutor(max_workers=2) as workers:

        def change(title):
            return client.patch(
                url, json={"title": title}, headers={"If-Match": task.headers["etag"]}
            )

        responses = list(workers.map(change, ("Candidate A", "Candidate B")))
    assert sorted(response.status_code for response in responses) == [200, 412]
    assert client.get(url).json() == next(
        response.json() for response in responses if response.status_code == 200
    )


def test_application_representation_uses_one_database_snapshot(client):
    app = make_application(client)
    url = app.headers["location"]
    interleaved = False

    def add_task_after_parent_read(
        conn, cursor, statement, params, context, executemany
    ):
        nonlocal interleaved
        if (
            not interleaved
            and statement.startswith("SELECT")
            and "FROM applications" in statement
        ):
            interleaved = True
            with ThreadPoolExecutor(max_workers=1) as worker:
                result = worker.submit(
                    client.post, f"{url}/tasks", json={"title": "Concurrent follow-up"}
                ).result(timeout=5)
            assert result.status_code == 201

    event.listen(Engine, "after_cursor_execute", add_task_after_parent_read)
    try:
        earlier = client.get(url)
    finally:
        event.remove(Engine, "after_cursor_execute", add_task_after_parent_read)
    assert interleaved
    assert earlier.headers["etag"] == app.headers["etag"]
    assert earlier.json()["tasks"] == []
    assert len(client.get(url).json()["tasks"]) == 1
