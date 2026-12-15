from datetime import UTC, datetime, timedelta
from importlib import import_module

import pytest

NOW = datetime(2026, 12, 15, 12, tzinfo=UTC)


def module():
    return import_module("careersync.gmail_sync")


class FixtureMailbox:
    def __init__(self):
        self.fetches = []
        self.stale = {"expired"}
        self.attempts = 0
        self.since = None

    def anchor(self):
        return "baseline-1"

    def search(self, criteria, token):
        self.since = criteria.since
        assert criteria.terms == ("recruitment",)
        return (
            module().IdPage(("old", "application"), "next")
            if token is None
            else module().IdPage(("sent", "application"))
        )

    def history(self, checkpoint, token):
        if checkpoint in self.stale:
            raise module().ExpiredCheckpoint
        return module().HistoryPage(
            ("interview", "application"), ("deleted",), "fresh-2"
        )

    def message(self, identifier):
        self.fetches.append(identifier)
        if identifier == "application":
            self.attempts += 1
            if self.attempts == 1:
                raise module().RetryableProviderError
        dates = {"old": NOW - timedelta(days=31), "sent": NOW - timedelta(days=4)}
        subjects = {
            "application": "Permohonan diterima",
            "sent": "Application follow-up",
            "interview": "Interview invitation",
            "old": "Offer of employment",
        }
        return module().Message(
            identifier,
            "fictional-thread",
            dates.get(identifier, NOW),
            "sent" if identifier == "sent" else "incoming",
            subjects[identifier],
            "Company: Fable Data\nPosition: Engineer",
        )


def test_pages_bounded_window_catchup_and_retry():
    sync = module()
    mailbox = FixtureMailbox()
    delays = []
    result = sync.collect(
        mailbox, None, sync.Criteria(NOW, ("recruitment",)), pause=delays.append
    )
    assert mailbox.since == NOW - timedelta(days=30)
    assert result.checkpoint == "fresh-2"
    assert [p.message_id for p in result.proposals] == [
        "application",
        "sent",
        "interview",
    ]
    assert [p.event.event for p in result.proposals] == [
        "application_confirmation",
        "follow_up",
        "interview_invitation",
    ]
    assert [p.direction for p in result.proposals] == ["incoming", "sent", "incoming"]
    assert mailbox.fetches.count("application") == 2  # first transport attempt failed
    assert len(delays) == 1
    assert result.deleted_ids == ("deleted",)


def test_expired_checkpoint_restarts_a_bounded_baseline():
    sync = module()
    mailbox = FixtureMailbox()
    result = sync.collect(
        mailbox, "expired", sync.Criteria(NOW, ("recruitment",)), pause=lambda _: None
    )
    assert result.recovered
    assert result.checkpoint == "fresh-2"
    assert mailbox.since == NOW - timedelta(days=30)


def test_cyclic_provider_pages_never_return_a_checkpoint():
    sync = module()

    class BadMailbox(FixtureMailbox):
        def search(self, criteria, token):
            return sync.IdPage((), "cycle")

    with pytest.raises(sync.ProviderProtocolError):
        sync.collect(BadMailbox(), None, sync.Criteria(NOW), pause=lambda _: None)


def test_deleted_message_never_returns_a_new_proposal():
    sync = module()

    class DeletedMailbox(FixtureMailbox):
        def history(self, checkpoint, token):
            return sync.HistoryPage(("interview",), ("interview",), "fresh-2")

    result = sync.collect(
        DeletedMailbox(), "start", sync.Criteria(NOW), pause=lambda _: None
    )
    assert result.proposals == ()
    assert result.deleted_ids == ("interview",)


def test_future_message_forces_replay_instead_of_advancing():
    sync = module()

    class LaterMailbox(FixtureMailbox):
        def message(self, identifier):
            return sync.Message(
                identifier,
                "thread",
                NOW + timedelta(seconds=1),
                "incoming",
                "Interview invitation",
                "",
            )

    with pytest.raises(sync.ProviderProtocolError, match="beyond run boundary"):
        sync.collect(LaterMailbox(), "start", sync.Criteria(NOW), pause=lambda _: None)
