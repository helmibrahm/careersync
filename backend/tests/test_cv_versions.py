from uuid import uuid4

from fastapi.testclient import TestClient

CV = "/api/v1/cv-versions"
APPS = "/api/v1/applications"


def version(client: TestClient, label: str = "v1", **extra):
    return client.post(
        CV,
        json={
            "name": "Fictional Engineering CV",
            "label": label,
            "category": "Cloud Engineering",
            "filename": "<img src=x>",
            "notes": "<script>fictional</script>",
            **extra,
        },
    )


def test_create_list_and_clone_version_without_overwriting_predecessor(client):
    first = version(client)
    assert first.status_code == 201
    item = first.json()
    assert (
        item["filename"] == "<img src=x>"
        and item["notes"] == "<script>fictional</script>"
    )
    assert item["application_count"] == 0 and not item["retired"]
    assert item["created_at"] == item["updated_at"]
    second = version(client, "v2", predecessor_id=item["id"])
    assert second.status_code == 201
    assert second.json()["id"] != item["id"]
    assert second.json()["predecessor_id"] == item["id"]
    assert client.get(f"{CV}/{item['id']}").json()["label"] == "v1"
    listed = client.get(CV, params={"search": "Cloud", "status": "active"}).json()[
        "items"
    ]
    assert {
        row["label"] for row in listed if row["id"] in {item["id"], second.json()["id"]}
    } == {"v1", "v2"}
    rejected = version(client, "v3", predecessor_id=str(uuid4()))
    assert rejected.status_code == 404


def test_lifecycle_is_versioned_and_retired_filter_is_authoritative(client):
    created = version(client)
    assert created.status_code == 201
    path = CV + "/" + created.json()["id"]
    old = created.headers["etag"]
    retired = client.patch(path, json={"retired": True}, headers={"If-Match": old})
    assert retired.status_code == 200 and retired.json()["retired"]
    assert (
        client.patch(
            path, json={"retired": False}, headers={"If-Match": old}
        ).status_code
        == 412
    )
    listed = client.get(CV, params={"status": "retired"}).json()["items"]
    assert retired.json()["id"] in {row["id"] for row in listed}
    assert client.request("DELETE", path, json={}).status_code == 405
    restored = client.patch(
        path, json={"retired": False}, headers={"If-Match": retired.headers["etag"]}
    )
    assert restored.status_code == 200 and not restored.json()["retired"]
    no_op = client.patch(
        path, json={"retired": False}, headers={"If-Match": restored.headers["etag"]}
    )
    assert no_op.headers["etag"] == restored.headers["etag"]
    events = client.get(path + "/activity").json()["items"]
    assert [event["type"] for event in events] == [
        "cv_restored",
        "cv_retired",
        "cv_created",
    ]
    assert "fictional</script>" not in str(events)


def application(client, **extra):
    return client.post(
        APPS,
        json={
            "company_name": "Fictional Paper Orbit",
            "role_title": "Engineer",
            "stage": "screening",
            **extra,
        },
    )


def submission(cv, date="2026-12-10", **extra):
    return {
        "id": str(uuid4()),
        "cv_version_id": cv["id"],
        "cv_revision": cv["version"],
        "submitted_on": date,
        **extra,
    }


def test_application_create_with_optional_cv_and_rollback_on_invalid_selection(client):
    assert application(client).status_code == 201
    cv = version(client).json()
    draft = submission(cv)
    created = application(client, initial_cv=draft)
    assert created.status_code == 201 and created.json()["stage"] == "screening"
    loc = created.headers["location"]
    assert client.get(loc + "/cv-submissions").json()["items"][0]["label"] == "v1"
    assert application(client, initial_cv=draft).status_code == 409
    create_events = client.get(loc + "/history").json()["items"]
    assert {event["type"] for event in create_events} == {
        "application_created",
        "cv_version_associated",
    }
    rejected = application(
        client, initial_cv={**submission(cv), "cv_version_id": str(uuid4())}
    )
    assert rejected.status_code == 404


def test_submission_is_idempotent_and_correction_preserves_original_and_stage(client):
    one, two = version(client).json(), version(client, "v2").json()
    app = application(client)
    loc = app.headers["location"]
    path = loc + "/cv-submissions"
    headers = {"If-Match": app.headers["etag"]}
    original = submission(one)
    assert client.post(path, json=original).status_code == 428
    first = client.post(path, json=original, headers=headers)
    assert first.status_code == 201
    assert (
        client.post(path, json=original, headers=headers).json()["id"]
        == first.json()["id"]
    )
    assert (
        client.post(
            path, json={**original, "submitted_on": "2026-12-11"}, headers=headers
        ).status_code
        == 409
    )
    headers = {"If-Match": first.headers["etag"]}
    assert (
        client.post(path, json=submission(one), headers=headers).json()["id"]
        == first.json()["id"]
    )
    second = client.post(path, json=submission(two, "2026-12-12"), headers=headers)
    assert second.status_code == 201
    assert (
        client.post(
            path, json=submission(one, "2026-12-13"), headers=headers
        ).status_code
        == 412
    )
    fix = submission(two, "2026-12-11", corrects_id=original["id"])
    corrected = client.post(
        path, json=fix, headers={"If-Match": second.headers["etag"]}
    )
    assert corrected.status_code == 201
    assert (
        client.post(path, json=fix, headers={"If-Match": second.headers["etag"]}).json()
        == corrected.json()
    )
    records = {item["id"]: item for item in client.get(path).json()["items"]}
    assert len(records) == 3 and records[original["id"]]["superseded_at"]
    assert (
        records[original["id"]]["label"] == "v1"
        and records[second.json()["id"]]["label"] == "v2"
    )
    assert records[fix["id"]]["corrects_id"] == original["id"]
    assert client.get(loc).json()["stage"] == "screening"
    history = client.get(loc + "/history").json()["items"]
    for kind in (
        "cv_submission_recorded",
        "cv_submission_updated",
        "cv_association_corrected",
    ):
        assert sum(item["type"] == kind for item in history) == 1
    assert "fictional</script>" not in str(history)


def test_retirement_edits_and_archiving_preserve_snapshots(client):
    cv = version(client)
    created = application(client, initial_cv=submission(cv.json()))
    assert created.status_code == 201
    loc = created.headers["location"]
    cv_path = CV + "/" + cv.json()["id"]
    edited = client.patch(
        cv_path,
        json={"retired": True, "label": "Renamed", "notes": "New note"},
        headers={"If-Match": cv.headers["etag"]},
    )
    assert edited.json()["application_count"] == 1
    blocked = client.post(
        loc + "/cv-submissions",
        json=submission(edited.json(), "2026-12-11"),
        headers={"If-Match": created.headers["etag"]},
    )
    assert blocked.status_code == 409
    archived = client.patch(
        loc, json={"archived": True}, headers={"If-Match": created.headers["etag"]}
    )
    assert archived.status_code == 200
    assert client.get(loc + "/cv-submissions").json()["items"][0]["label"] == "v1"
    linked = client.get(cv_path + "/applications").json()["items"]
    assert linked == [
        {
            "id": created.json()["id"],
            "role": "Engineer",
            "company": "Fictional Paper Orbit",
            "archived": True,
        }
    ]
    assert client.request("DELETE", cv_path, json={}).status_code == 405


def test_distinct_application_count_and_restrictive_foreign_key(client):
    from os import environ

    import pytest
    from sqlalchemy import create_engine, text
    from sqlalchemy.exc import IntegrityError

    cv = version(client).json()
    first = application(client, initial_cv=submission(cv))
    second = application(client, initial_cv=submission(cv))
    assert first.status_code == second.status_code == 201
    assert (
        client.post(
            first.headers["location"] + "/cv-submissions",
            json=submission(cv, "2026-12-11"),
            headers={"If-Match": first.headers["etag"]},
        ).status_code
        == 201
    )
    assert client.get(f"{CV}/{cv['id']}").json()["application_count"] == 2
    engine = create_engine(
        environ["CAREERSYNC_TEST_DATABASE_URL"], hide_parameters=True
    )
    try:
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(
                text("DELETE FROM cv_versions WHERE id = :id"), {"id": cv["id"]}
            )
    finally:
        engine.dispose()


def test_date_only_correction_keeps_original_identity_after_edit_and_retirement(client):
    cv = version(client)
    app = application(client, initial_cv=submission(cv.json()))
    path = app.headers["location"] + "/cv-submissions"
    original = client.get(path).json()["items"][0]
    edit = client.patch(
        CV + "/" + cv.json()["id"],
        json={"label": "Different", "retired": True},
        headers={"If-Match": cv.headers["etag"]},
    )
    assert edit.status_code == 200
    fixed = client.post(
        path,
        json=submission(edit.json(), "2026-12-11", corrects_id=original["id"]),
        headers={"If-Match": app.headers["etag"]},
    )
    assert fixed.status_code == 201 and fixed.json()["label"] == original["label"]
    assert fixed.json()["cv_version_id"] == original["cv_version_id"]
    same = client.post(
        path,
        json=submission(edit.json(), "2026-12-11", corrects_id=fixed.json()["id"]),
        headers={"If-Match": fixed.headers["etag"]},
    )
    assert same.status_code == 201 and same.headers["etag"] == fixed.headers["etag"]
    assert len(client.get(path).json()["items"]) == 2


def test_duplicate_and_noop_requests_reserve_the_full_payload(client):
    cv = version(client).json()
    app = application(client)
    path = app.headers["location"] + "/cv-submissions"
    original = submission(cv)
    saved = client.post(path, json=original, headers={"If-Match": app.headers["etag"]})
    assert saved.status_code == 201
    latest = {"If-Match": saved.headers["etag"]}
    for duplicate in (submission(cv), submission(cv, corrects_id=original["id"])):
        assert (
            client.post(path, json=duplicate, headers=latest).json()["id"]
            == original["id"]
        )
        assert (
            client.post(path, json=duplicate, headers=latest).json()["id"]
            == original["id"]
        )
        assert (
            client.post(
                path, json={**duplicate, "submitted_on": "2026-12-12"}, headers=latest
            ).status_code
            == 409
        )
    changed_revision = {**original, "cv_revision": cv["version"] + 1}
    assert client.post(path, json=changed_revision, headers=latest).status_code == 409
    assert len(client.get(path).json()["items"]) == 1
    assert len(client.get(app.headers["location"] + "/history").json()["items"]) == 2


def test_history_rows_and_revision_share_a_single_select(client):
    from sqlalchemy import event
    from sqlalchemy.engine import Engine

    cv = version(client).json()
    app = application(client, initial_cv=submission(cv))
    assert app.status_code == 201
    statements = []

    def observe(_conn, _cursor, sql, _parameters, _context, _many):
        statements.append(sql)

    event.listen(Engine, "before_cursor_execute", observe)
    try:
        history = client.get(app.headers["location"] + "/cv-submissions")
    finally:
        event.remove(Engine, "before_cursor_execute", observe)
    assert history.status_code == 200 and history.headers["etag"] == app.headers["etag"]
    assert history.json()["items"][0]["cv_version_id"] == cv["id"]
    relevant = [
        sql
        for sql in statements
        if "FROM applications" in sql or "FROM cv_submissions" in sql
    ]
    assert (
        len(relevant) == 1
        and "cv_submissions" in relevant[0]
        and "applications.version" in relevant[0]
    )
