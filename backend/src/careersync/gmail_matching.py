"""Conservative candidate resolution. Outputs a suggestion, never a mutation."""

import unicodedata
from collections.abc import Collection, Iterable
from dataclasses import dataclass
from uuid import UUID


@dataclass(frozen=True, slots=True)
class Candidate:
    id: UUID
    company: str
    position: str


def _key(value: str) -> str:
    return " ".join(unicodedata.normalize("NFKC", value).casefold().split())


def suggest(
    candidates: Iterable[Candidate],
    *,
    company: str | None = None,
    position: str | None = None,
    thread_candidates: Collection[UUID] = (),
    reference_candidates: Collection[UUID] = (),
) -> UUID | None:
    """Use only owner-scoped CRM rows and previously owner-confirmed link evidence."""
    rows = {row.id: row for row in candidates}
    options = set(rows)
    strong = False
    for user_confirmed in (thread_candidates, reference_candidates):
        if user_confirmed:
            options.intersection_update(user_confirmed)
            strong = True
    if company and (company_key := _key(company)):
        options = {
            identifier
            for identifier in options
            if _key(rows[identifier].company) == company_key
        }
    else:
        company_key = ""
    if position and (position_key := _key(position)):
        options = {
            identifier
            for identifier in options
            if _key(rows[identifier].position) == position_key
        }
        strong |= bool(company_key)
    return next(iter(options)) if strong and len(options) == 1 else None
