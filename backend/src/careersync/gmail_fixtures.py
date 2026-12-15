"""A fixed, fictional Gmail-shaped source with no I/O or configuration."""

from datetime import datetime, timedelta
from typing import Literal

from .gmail_sync import Criteria, ExpiredCheckpoint, HistoryPage, IdPage, Message

MESSAGES: tuple[tuple[str, str, Literal["incoming", "sent"], str, str], ...] = (
    (
        "jobstreet-application",
        "fable-analyst",
        "incoming",
        "JobStreet: Application received",
        "Company: Fable Data\nPosition: Data Analyst\nApplication reference: JS-FICTION-42",
    ),
    (
        "linkedin-screen",
        "fable-engineer",
        "incoming",
        "LinkedIn: Initial screening call",
        "Company: Fable Data\nPosition: Platform Engineer\nRecruiter: Avery Example",
    ),
    (
        "myfuturejobs-assessment",
        "lumen-developer",
        "incoming",
        "MYFutureJobs: Penilaian teknikal",
        "Syarikat: Lumen Contoh\nJawatan: Pembangun Perisian\nTindakan diminta: Lengkapkan penilaian",
    ),
    (
        "direct-interview",
        "fable-analyst",
        "incoming",
        "Jemputan temu duga",
        "Syarikat: Fable Data\nJawatan: Data Analyst\nRequested action: Confirm availability",
    ),
    (
        "portal-ambiguous",
        "northwind-specialist",
        "incoming",
        "Update on your job application",
        "Company: Northwind Example\nPosition: Research Specialist",
    ),
    (
        "sent-follow-up",
        "northwind-specialist",
        "sent",
        "Application follow-up",
        "Company: Northwind Example\nPosition: Research Specialist",
    ),
    (
        "unrelated-parcel",
        "unrelated",
        "incoming",
        "Parcel delivery confirmation",
        "Your order was delivered.",
    ),
)


class FixtureMailbox:
    def __init__(self, epoch: datetime):
        self.messages = {
            key: Message(
                key, thread, epoch - timedelta(days=index + 1), direction, subject, body
            )
            for index, (key, thread, direction, subject, body) in enumerate(MESSAGES)
        }

    def anchor(self) -> str:
        return "fixture-anchor-v1"

    def search(self, criteria: Criteria, token: str | None) -> IdPage:
        ids = tuple(
            key
            for key, message in self.messages.items()
            if not criteria.terms
            or any(
                term.casefold()
                in (message.subject + "\n" + message.plain_text).casefold()
                for term in criteria.terms
            )
        )
        return (
            IdPage(ids[:3], "fixture-page-2" if len(ids) > 3 else None)
            if token is None
            else IdPage(ids[3:])
        )

    def history(self, checkpoint: str, token: str | None) -> HistoryPage:
        if checkpoint not in {"fixture-anchor-v1", "fixture-terminal-v1"}:
            raise ExpiredCheckpoint
        # Re-deliver one ID to exercise persistent deduplication.
        added = (
            ("jobstreet-application",) if checkpoint == "fixture-terminal-v1" else ()
        )
        return HistoryPage(added, (), "fixture-terminal-v1")

    def message(self, identifier: str) -> Message | None:
        return self.messages.get(identifier)
