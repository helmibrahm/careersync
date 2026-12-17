from datetime import UTC, datetime


def test_interview_hub(client, monkeypatch):
    monkeypatch.setattr(
        "careersync.service.utc_now", lambda: datetime(2040, 1, 1, 15, 59, tzinfo=UTC)
    )
    created = client.post(
        "/api/v1/applications",
        json={
            "company_name": "Fictional Quartz",
            "role_title": "Engineer",
            "stage": "applied",
        },
    )
    app = created.headers["location"]
    hub = app + "/hub"
    start = client.get(hub)
    assert start.status_code == 200
    assert start.json()["description"] is None
    posting = {
        "body": "<script>fictional text</script>",
        "url": "https://example.invalid/posting",
        "captured_on": "2040-01-01",
    }

    def write(kind, payload, version):
        return client.put(hub + "/" + kind, json=payload, headers={"If-Match": version})

    saved = write("description", posting, start.headers["etag"])
    assert saved.status_code == 200
    assert saved.json()["description"]["body"] == posting["body"]
    assert write("description", posting, start.headers["etag"]).status_code == 412
    assert (
        write(
            "description",
            {**posting, "url": "javascript:void(0)"},
            saved.headers["etag"],
        ).status_code
        == 422
    )
    same = write("description", posting, saved.headers["etag"])
    assert same.headers["etag"] == saved.headers["etag"]
    edited = write(
        "description",
        {**posting, "responsibilities": "Build fictional tools"},
        saved.headers["etag"],
    )
    assert edited.json()["description"]["responsibilities"] == "Build fictional tools"
    prep = write(
        "preparation",
        {
            "checklist": [{"title": "Practice", "done": True}],
            "notes": "private fictional note",
        },
        edited.headers["etag"],
    )
    assert prep.json()["preparation"]["checklist"][0]["done"] is True
    rounds = hub + "/rounds"
    payload = {
        "title": "Panel",
        "status": "scheduled",
        "due_at": "2040-01-02T00:01:00+08:00",
        "timezone": "Asia/Kuala_Lumpur",
    }
    first = client.post(rounds, json=payload)
    second = client.post(rounds, json={"title": "Screen", "status": "planned"})
    assert first.status_code == second.status_code == 201
    assert client.post(rounds, json=payload).status_code == 409
    assert len(client.get(hub).json()["rounds"]) == 2
    id = first.json()["id"]
    assert [
        r["id"]
        for r in client.get("/api/v1/today").json()["tomorrow"]
        if r["application_id"] == created.json()["id"]
    ] == [id]
    task = f"{app}/tasks/{id}"
    moved = client.patch(
        task,
        json={"due_at": "2040-01-03T10:00:00+08:00"},
        headers={"If-Match": first.headers["etag"]},
    )
    assert moved.status_code == 200
    assert (
        client.get(hub).json()["rounds"][
            0 if client.get(hub).json()["rounds"][0]["id"] == id else 1
        ]["status"]
        == "rescheduled"
    )
    done = client.patch(
        task, json={"completed": True}, headers={"If-Match": moved.headers["etag"]}
    )
    assert done.status_code == 200
    assert client.get(app).json()["stage"] == "applied"
    history = client.get(app + "/history").json()["items"]
    kinds = [x["type"] for x in history]
    for kind in (
        "job_description_saved",
        "job_description_updated",
        "prep_checklist_updated",
        "interview_scheduled",
        "interview_rescheduled",
        "interview_completed",
    ):
        assert kinds.count(kind) == 1
    schedule = next(
        x["interview_schedule"] for x in history if x["type"] == "interview_rescheduled"
    )
    assert schedule["round_id"] == id
    assert datetime.fromisoformat(schedule["before"]) == datetime(
        2040, 1, 1, 16, 1, tzinfo=UTC
    )
    assert datetime.fromisoformat(schedule["after"]) == datetime(
        2040, 1, 3, 2, 0, tzinfo=UTC
    )
    assert "private fictional note" not in str(history)
    assert "<script>" not in str(history)
    current = client.get(hub)
    deleted = client.delete(
        hub + "/description",
        headers={
            "If-Match": current.headers["etag"],
            "Content-Type": "application/json",
        },
    )
    assert deleted.status_code == 200 and deleted.json()["description"] is None


def test_hub_read_uses_single_complete_snapshot(client):
    from sqlalchemy import event
    from sqlalchemy.engine import Engine

    app = client.post(
        "/api/v1/applications",
        json={"company_name": "Fictional Glass", "role_title": "Analyst"},
    )
    path = app.headers["location"] + "/hub"
    assert client.post(path + "/rounds", json={"title": "Panel"}).status_code == 201
    selects = []

    def collect(conn, cursor, sql, parameters, context, executemany):
        if sql.lstrip().upper().startswith("SELECT"):
            selects.append(sql)

    event.listen(Engine, "before_cursor_execute", collect)
    try:
        assert client.get(path).json()["rounds"][0]["status"] == "planned"
    finally:
        event.remove(Engine, "before_cursor_execute", collect)
    assert len(selects) == 1
    assert all(
        field in selects[0]
        for field in (
            "job_description",
            "interview_preparation",
            "round_details",
            "due_at",
            "version",
        )
    )


def test_posting_accepts_large_unicode_at_documented_length(client):
    app = client.post(
        "/api/v1/applications",
        json={"company_name": "Fictional Lantern", "role_title": "Tester"},
    )
    path = app.headers["location"] + "/hub/description"
    posting = {
        "body": "界" * 20_000,
        "requirements": "界" * 4000,
        "captured_on": "2040-01-01",
    }
    response = client.put(path, json=posting, headers={"If-Match": app.headers["etag"]})
    assert response.status_code == 200
    assert response.json()["description"]["body"] == posting["body"]
    assert (
        client.put(
            path,
            json={**posting, "body": "x" * 600_000},
            headers={"If-Match": response.headers["etag"]},
        ).status_code
        == 413
    )


def test_only_supported_uuid_hub_writes_have_larger_body_budget(client):
    app = client.post(
        "/api/v1/applications",
        json={"company_name": "Fictional Lantern", "role_title": "Tester"},
    )
    root = app.headers["location"] + "/hub"
    payload = {"body": "界" * 12_000}
    for method, path in (
        ("POST", root + "/description"),
        ("DELETE", root + "/description"),
        ("PUT", root + "/rounds"),
        ("PUT", root + "/rounds/" + "-" * 36),
        ("PUT", "/api/v1/applications/" + "a" * 36 + "/hub/description"),
        ("POST", "/api/v1/applications"),
    ):
        assert client.request(method, path, json=payload).status_code == 413, (
            method,
            path,
        )
