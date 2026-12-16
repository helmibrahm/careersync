from datetime import UTC, datetime


def test_categorized_tasks_and_local_midnight(client, monkeypatch):
    monkeypatch.setattr(
        "careersync.service.utc_now", lambda: datetime(2040, 1, 1, 15, 59, tzinfo=UTC)
    )
    app = client.post(
        "/api/v1/applications",
        json={
            "company_name": "Fictional Quartz",
            "role_title": "Platform Engineer",
            "stage": "applied",
        },
    )
    path = app.headers["location"]
    prep = client.post(
        f"{path}/tasks", json={"title": "Prepare", "category": "interview_preparation"}
    )
    assert prep.status_code == 201
    assert prep.json()["category"] == "interview_preparation"
    assert (
        client.post(
            f"{path}/tasks",
            json={
                "title": "Invalid",
                "category": "interview",
                "due_date": "2040-01-02",
            },
        ).status_code
        == 422
    )
    interview = client.post(
        f"{path}/tasks",
        json={
            "title": "Panel",
            "category": "interview",
            "due_at": "2040-01-02T00:01:00+08:00",
        },
    )
    assessment = client.post(
        f"{path}/tasks",
        json={"title": "Exercise", "category": "assessment", "due_date": "2040-01-01"},
    )
    assert interview.status_code == assessment.status_code == 201
    assert (
        client.patch(
            interview.headers["location"],
            json={"due_at": None},
            headers={"If-Match": interview.headers["etag"]},
        ).status_code
        == 422
    )

    def buckets():
        view = client.get("/api/v1/today").json()
        assert view["time_zone"] == "Asia/Kuala_Lumpur"
        return {
            key: {item["id"] for item in view[key]}
            for key in ("overdue", "today", "tomorrow", "upcoming", "undated")
        }

    first = buckets()
    assert interview.json()["id"] in first["tomorrow"]
    assert assessment.json()["id"] in first["today"]
    assert prep.json()["id"] in first["undated"]
    monkeypatch.setattr(
        "careersync.service.utc_now", lambda: datetime(2040, 1, 1, 16, 0, tzinfo=UTC)
    )
    assert interview.json()["id"] in buckets()["today"]
    assert assessment.json()["id"] in buckets()["overdue"]
    task_path = prep.headers["location"]
    done = client.patch(
        task_path, json={"completed": True}, headers={"If-Match": prep.headers["etag"]}
    )
    assert done.json()["completed_at"]
    assert prep.json()["id"] not in buckets()["undated"]
    reopened = client.patch(
        task_path, json={"completed": False}, headers={"If-Match": done.headers["etag"]}
    )
    assert reopened.json()["completed_at"] is None
    assert prep.json()["id"] in buckets()["undated"]
    rescheduled = client.patch(
        assessment.headers["location"],
        json={"due_date": "2040-01-03"},
        headers={"If-Match": assessment.headers["etag"]},
    )
    assert rescheduled.status_code == 200
    assert assessment.json()["id"] in buckets()["tomorrow"]
    assert client.get(path).json()["stage"] == "applied"
    history = client.get(f"{path}/history").json()["items"]
    assert [row["type"] for row in history].count("task_completed") == 1
    assert [row["type"] for row in history].count("task_reopened") == 1
    assert any(
        row["type"] == "task_updated" and row["changed_fields"] == ["due_date"]
        for row in history
    )
