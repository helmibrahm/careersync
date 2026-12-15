"""Fixture-first Gmail collection. No network, OAuth, or record mutations here."""

import re
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from functools import partial
from time import sleep
from typing import Literal, Protocol

from .gmail_classification import Classification, classify

PAGE_LIMIT = 40
ID_LIMIT = 1000
ID = re.compile(r"[A-Za-z0-9_-]{1,160}")
TERM = re.compile(r"[\w -]{1,60}")


class ProviderProtocolError(Exception):
    """Provider pages cannot be safely completed; do not advance checkpoint."""


class ExpiredCheckpoint(Exception):
    """The provider no longer accepts this cursor."""


class RetryableProviderError(Exception):
    """A transport, quota, or transient server failure."""


@dataclass(frozen=True, slots=True)
class Criteria:
    until: datetime
    terms: tuple[str, ...] = ()

    def __post_init__(self) -> None:
        if (
            self.until.utcoffset() is None
            or len(self.terms) > 10
            or any(not TERM.fullmatch(term) or not term.strip() for term in self.terms)
        ):
            raise ValueError("Invalid recruitment search criteria")

    @property
    def since(self) -> datetime:
        return self.until - timedelta(days=30)


@dataclass(frozen=True, slots=True)
class IdPage:
    ids: tuple[str, ...]
    next_page: str | None = None


@dataclass(frozen=True, slots=True)
class HistoryPage:
    added: tuple[str, ...]
    deleted: tuple[str, ...]
    checkpoint: str | None
    next_page: str | None = None


@dataclass(frozen=True, slots=True)
class Message:
    id: str
    thread_id: str
    received_at: datetime
    direction: Literal["incoming", "sent"]
    subject: str
    plain_text: str


class Mailbox(Protocol):
    def anchor(self) -> str: ...

    def search(self, criteria: Criteria, token: str | None) -> IdPage: ...

    def history(self, checkpoint: str, token: str | None) -> HistoryPage: ...

    def message(self, identifier: str) -> Message | None:
        """Return None if absent, filtered, out of window, or not authorized by the adapter."""
        ...


@dataclass(frozen=True, slots=True)
class Proposal:
    message_id: str
    thread_id: str
    received_at: datetime
    direction: Literal["incoming", "sent"]
    event: Classification


@dataclass(frozen=True, slots=True)
class Collection:
    checkpoint: str
    proposals: tuple[Proposal, ...]
    deleted_ids: tuple[str, ...]
    recovered: bool


def _retry[T](callback: Callable[[], T], pause: Callable[[float], None]) -> T:
    for delay in (0.25, 0.75):
        try:
            return callback()
        except RetryableProviderError:
            pause(delay)
    return callback()


def _opaque(value: str) -> str:
    if not value or len(value) > 2048 or not value.isascii() or not value.isprintable():
        raise ProviderProtocolError("Invalid opaque page or checkpoint")
    return value


def _merge_ids(target: dict[str, None], identifiers: tuple[str, ...]) -> None:
    if len(identifiers) > ID_LIMIT:
        raise ProviderProtocolError("Mailbox batch limit exceeded")
    for identifier in identifiers:
        if not ID.fullmatch(identifier):
            raise ProviderProtocolError("Invalid provider message identifier")
        target[identifier] = None
    if len(target) > ID_LIMIT:
        raise ProviderProtocolError("Mailbox batch limit exceeded")


def _page(value: str, seen: set[str]) -> str:
    token = _opaque(value)
    if token in seen:
        raise ProviderProtocolError("Repeated page token")
    seen.add(token)
    return token


def _search(
    mailbox: Mailbox, criteria: Criteria, pause: Callable[[float], None]
) -> dict[str, None]:
    identifiers: dict[str, None] = {}
    tokens: set[str] = set()
    token: str | None = None
    for _ in range(PAGE_LIMIT):
        page = _retry(partial(mailbox.search, criteria, token), pause)
        _merge_ids(identifiers, page.ids)
        if page.next_page is None:
            return identifiers
        token = _page(page.next_page, tokens)
    raise ProviderProtocolError("Search page limit exceeded")


def _history(
    mailbox: Mailbox, checkpoint: str, pause: Callable[[float], None]
) -> tuple[dict[str, None], dict[str, None], str]:
    added: dict[str, None] = {}
    deleted: dict[str, None] = {}
    tokens: set[str] = set()
    token: str | None = None
    for _ in range(PAGE_LIMIT):
        page = _retry(partial(mailbox.history, checkpoint, token), pause)
        _merge_ids(added, page.added)
        _merge_ids(deleted, page.deleted)
        if page.next_page is None:
            if page.checkpoint is None:
                raise ProviderProtocolError("Missing terminal checkpoint")
            return added, deleted, _opaque(page.checkpoint)
        token = _page(page.next_page, tokens)
    raise ProviderProtocolError("History page limit exceeded")


def collect(
    mailbox: Mailbox,
    checkpoint: str | None,
    criteria: Criteria,
    *,
    pause: Callable[[float], None] = sleep,
    backfill_criteria: Callable[[], Criteria] | None = None,
) -> Collection:
    """Collect everything before returning a checkpoint. Caller persists atomically."""
    identifiers: dict[str, None] = {}
    history = None
    if checkpoint is not None:
        try:
            history = _history(mailbox, _opaque(checkpoint), pause)
        except ExpiredCheckpoint:
            pass
    recovered = checkpoint is not None and history is None
    if history is None:
        anchor = _opaque(_retry(mailbox.anchor, pause))
        if backfill_criteria is not None:
            criteria = backfill_criteria()
        identifiers = _search(mailbox, criteria, pause)
        history = _history(mailbox, anchor, pause)
    added, deleted, terminal = history
    _merge_ids(identifiers, tuple(added))
    proposals = []
    for identifier in identifiers:
        if identifier in deleted:
            continue
        message = _retry(partial(mailbox.message, identifier), pause)
        if message is None:
            continue
        if (
            message.id != identifier
            or not ID.fullmatch(message.thread_id)
            or message.direction not in {"incoming", "sent"}
            or message.received_at.utcoffset() is None
        ):
            raise ProviderProtocolError("Invalid message envelope")
        if message.received_at > criteria.until:
            raise ProviderProtocolError(
                "Message arrived beyond run boundary; keep checkpoint"
            )
        if message.received_at < criteria.since:
            continue
        event = classify(message.subject, message.plain_text)
        if event.requires_review:
            proposals.append(
                Proposal(
                    identifier,
                    message.thread_id,
                    message.received_at,
                    message.direction,
                    event,
                )
            )
    return Collection(terminal, tuple(proposals), tuple(deleted), recovered)
