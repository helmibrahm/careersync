import hashlib
from datetime import UTC, datetime
from uuid import uuid4

import pytest

from careersync.auth_config import PrivateSettings
from careersync.gmail_sync import Criteria, ExpiredCheckpoint, collect


def settings():
    from careersync.gmail_google import GmailSettings

    return GmailSettings(
        "https://localhost:4443",
        "gmail-fictional.apps.googleusercontent.com",
        "placeholder-client-secret",
        hashlib.sha256(b"fictional test encryption").digest(),
        hashlib.sha256(b"fictional test dedupe").digest(),
    )


def test_config_requires_independent_client_and_keys(monkeypatch):
    from careersync.gmail_google import gmail_settings

    auth = PrivateSettings(
        "https://localhost:4443",
        "localhost",
        "sign-in.apps.googleusercontent.com",
        "placeholder-login-secret",
        b"a" * 32,
    )
    assert gmail_settings(auth) is None
    monkeypatch.setenv("CAREERSYNC_GMAIL_CLIENT_ID", auth.client_id)
    with pytest.raises(RuntimeError):
        gmail_settings(auth)


def test_cipher_rejects_other_owner_and_purpose():
    from careersync.gmail_google import CredentialError

    config, owner = settings(), uuid4()
    value = config.seal(owner, "refresh", "synthetic-refresh-value")
    assert value.startswith("v1.") and "synthetic-refresh-value" not in value
    assert config.open(owner, "refresh", value) == "synthetic-refresh-value"
    for key, purpose in [(uuid4(), "refresh"), (owner, "verifier")]:
        with pytest.raises(CredentialError):
            config.open(key, purpose, value)


def test_mime_prefers_plain_and_ignores_named_text_attachments():
    from careersync.gmail_google import extract_text

    assert (
        extract_text(
            {
                "mimeType": "multipart/alternative",
                "parts": [
                    {"mimeType": "text/html", "body": {"data": "PGI-aHRtbDwvYj4"}},
                    {
                        "mimeType": "text/plain",
                        "filename": "resume.txt",
                        "body": {"data": "c2VjcmV0"},
                    },
                    {"mimeType": "text/plain", "body": {"data": "cGxhaW4"}},
                ],
            }
        )
        == "plain"
    )


def test_html_drops_scripts_attributes_and_remote_resources():
    import base64

    from careersync.gmail_google import extract_text

    html = b'<script>malicious</script><p>Hello <a href="https://trap.invalid">candidate</a></p><img src="https://trap.invalid/pixel">'
    output = extract_text(
        {
            "mimeType": "text/html",
            "body": {"data": base64.urlsafe_b64encode(html).decode()},
        }
    )
    assert output.strip() == "Hello candidate"


def test_gmail_history_404_is_expired_checkpoint():
    from careersync.gmail_google import GmailMailbox, Reply

    def get(path, params):
        assert path == "/history" and params["startHistoryId"] == "123"
        return Reply(404, {})

    mailbox = GmailMailbox(get, Criteria(datetime.now(UTC)))
    with pytest.raises(ExpiredCheckpoint):
        mailbox.history("123", None)


@pytest.mark.parametrize(
    "status,retry_after,attempts", [(429, "2", 3), (503, "", 3), (429, "30", 1)]
)
def test_read_retries_respect_rate_and_retry_after(status, retry_after, attempts):
    from careersync.gmail_google import RateBoundReads, Reply
    from careersync.gmail_sync import ProviderProtocolError

    now = 0.0
    times = []

    def pause(delay):
        nonlocal now
        now += delay

    def get(path, params):
        times.append(now)
        return Reply(status, {}, retry_after)

    reads = RateBoundReads(get, clock=lambda: now, pause=pause)
    with pytest.raises(ProviderProtocolError):
        reads("/history", {})
    assert len(times) == attempts
    if attempts > 1:
        assert times[1] >= (2 if retry_after else 0.5)


def test_paginated_initial_and_incremental_mailbox_are_read_only():
    import base64

    from careersync.gmail_google import GmailMailbox, Reply

    now = datetime(2026, 10, 12, 10, tzinfo=UTC)
    criteria = Criteria(now)
    paths = []

    def get(path, params):
        paths.append((path, params))
        if path == "/profile":
            return Reply(200, {"historyId": "123"})
        if path == "/messages":
            if params["maxResults"] == "1":
                return Reply(200, {"messages": [{"id": "m2"}]})
            assert (
                "after:" in params["q"]
                and "in:sent" in params["q"]
                and "in:inbox" in params["q"]
            )
            return Reply(
                200,
                {"messages": [{"id": "m2"}]}
                if "pageToken" in params
                else {"messages": [{"id": "m1"}], "nextPageToken": "p2"},
            )
        if path == "/history":
            return Reply(
                200,
                {
                    "historyId": "125",
                    "history": [{"messagesAdded": [{"message": {"id": "m2"}}]}],
                },
            )
        identifier = path.rsplit("/", 1)[1]
        if params["format"] == "minimal":
            return Reply(200, {"historyId": "123"})
        if params["format"] == "metadata":
            return Reply(
                200,
                {
                    "id": identifier,
                    "threadId": "t1",
                    "internalDate": str(int(now.timestamp() * 1000)),
                    "labelIds": ["INBOX"] if identifier == "m1" else ["SENT"],
                    "payload": {
                        "headers": [
                            {"name": "Subject", "value": "Interview invitation"}
                        ]
                    },
                },
            )
        assert params["format"] == "full"
        return Reply(
            200,
            {
                "id": identifier,
                "payload": {
                    "mimeType": "text/plain",
                    "body": {
                        "data": base64.urlsafe_b64encode(
                            b"Interview invitation\nCompany: Fictional Studio\nPosition: QA Engineer"
                        ).decode()
                    },
                },
            },
        )

    baseline = collect(GmailMailbox(get, criteria), None, criteria)
    assert baseline.checkpoint == "125"
    assert {(p.message_id, p.direction) for p in baseline.proposals} == {
        ("m1", "incoming"),
        ("m2", "sent"),
    }
    assert [p for p, params in paths if "q" in params].count("/messages") == 2
    paths.clear()
    delta = collect(GmailMailbox(get, criteria), baseline.checkpoint, criteria)
    assert [p.message_id for p in delta.proposals] == ["m2"]
    assert all(p not in ("/profile", "/messages") for p, _ in paths)
