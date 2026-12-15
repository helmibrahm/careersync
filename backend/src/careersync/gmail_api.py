"""Owner-scoped review DTOs and routes for Gmail proposals."""

from collections import defaultdict
from collections.abc import Callable, Iterator
from datetime import datetime
from typing import Annotated, Literal, Self
from uuid import UUID

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, Field, StrictBool, model_validator
from sqlalchemy import or_, select

from .contracts import Input
from .gmail_actions import create_confirmed_application, prepare_interview
from .gmail_fixtures import FixtureMailbox
from .gmail_live import GmailLive
from .gmail_matching import Candidate, suggest
from .gmail_store import GmailReview, GmailStore, GmailSyncState, StaleSync
from .gmail_sync import Criteria, ProviderProtocolError, RetryableProviderError, collect
from .models import Application, Company, utc_now
from .service import CRM, Problem


class ReviewItem(BaseModel):
    id: UUID
    received_at: datetime
    direction: str
    status: str
    decided_at: datetime | None
    details: dict[str, str]
    suggested_application_id: UUID | None
    related_application_id: UUID | None


class ReviewPage(BaseModel):
    connected: bool = False
    items: list[ReviewItem]
    last_sync_at: datetime | None


class ReviewDecision(Input):
    decision: Literal["approved", "dismissed", "corrected"]
    related_application_id: UUID | None = None
    apply_to_crm: StrictBool = False
    expected_application_version: Annotated[int, Field(strict=True, ge=1)] | None = None

    @model_validator(mode="after")
    def validate_related(self) -> Self:
        if (self.decision == "corrected" and self.related_application_id is None) or (
            self.decision == "dismissed" and self.related_application_id is not None
        ):
            raise ValueError("Review decision and related application do not agree")
        if self.apply_to_crm and self.decision != "approved":
            raise ValueError("CRM changes require an explicit approval")
        if self.expected_application_version is not None and (
            not self.apply_to_crm or self.related_application_id is None
        ):
            raise ValueError("Application revision only applies to an explicit edit")
        return self


class FixtureResult(BaseModel):
    added: int
    recovered: bool


def register_gmail(
    router: APIRouter,
    access: Callable[..., Iterator[CRM]],
    *,
    fixture_sync: bool,
    live: GmailLive | None = None,
) -> None:
    Service = Annotated[CRM, Depends(access)]

    @router.get("/gmail/review")
    def review(crm: Service) -> ReviewPage:
        owner = crm.repo.owner_id
        store = GmailStore(crm.session, owner)
        rows = store.items()
        state = crm.session.get(GmailSyncState, owner)
        candidates = []
        threads: dict[str, set[UUID]] = defaultdict(set)
        references: dict[str, set[UUID]] = defaultdict(set)
        if rows:
            # Include no suggestion for an oversized candidate set rather than guessing
            # from a partial catalog. All joined records share the trusted owner.
            matches = list(
                crm.session.execute(
                    select(Application.id, Company.name, Application.role_title)
                    .join(
                        Company,
                        (Company.id == Application.company_id)
                        & (Company.owner_id == owner),
                    )
                    .where(
                        Application.owner_id == owner, Application.archived.is_(False)
                    )
                    .limit(501)
                )
            )
            if len(matches) <= 500:
                candidates = [
                    Candidate(identifier, company, position)
                    for identifier, company, position in matches
                ]
                refs = [
                    row.details["reference"]
                    for row in rows
                    if "reference" in row.details
                ]
                ref_column = GmailReview.details["reference"].astext
                confirmed = list(
                    crm.session.execute(
                        select(
                            GmailReview.thread_id,
                            ref_column,
                            GmailReview.related_application_id,
                        )
                        .where(
                            GmailReview.owner_id == owner,
                            GmailReview.related_application_id.is_not(None),
                            GmailReview.expires_at > utc_now(),
                            or_(
                                GmailReview.thread_id.in_(
                                    [row.thread_id for row in rows]
                                ),
                                ref_column.in_(refs),
                            ),
                        )
                        .limit(501)
                    )
                )
                if len(confirmed) <= 500:
                    for thread, reference, application_id in confirmed:
                        if application_id is not None:
                            threads[thread].add(application_id)
                            if reference:
                                references[reference].add(application_id)
        return ReviewPage(
            connected=live.connected(crm.session, owner) if live else False,
            items=[
                ReviewItem(
                    id=row.id,
                    received_at=row.received_at,
                    direction=row.direction,
                    status=row.status,
                    decided_at=row.decided_at,
                    details=row.details,
                    related_application_id=row.related_application_id,
                    suggested_application_id=row.related_application_id
                    or suggest(
                        candidates,
                        company=row.details.get("company"),
                        position=row.details.get("position"),
                        thread_candidates=threads[row.thread_id],
                        reference_candidates=references[
                            row.details.get("reference", "")
                        ],
                    ),
                )
                for row in rows
            ],
            last_sync_at=state.updated_at if state else None,
        )

    @router.patch("/gmail/review/{identifier}", status_code=204)
    def resolve(identifier: UUID, change: ReviewDecision, crm: Service) -> Response:
        now = utc_now()
        with crm.session.begin():
            store = GmailStore(crm.session, crm.repo.owner_id)
            if change.apply_to_crm:
                store.lock_owner()
            row = store.item(identifier, now=now, lock=True)
            if row is None:
                raise Problem(404, "not_found", "Review proposal not found.")
            if row.status != "pending":
                raise Problem(
                    409, "review_completed", "This proposal was already reviewed."
                )
            target = None
            if change.related_application_id is not None:
                target = crm.repo.application(change.related_application_id, lock=True)
                if target is None or target.archived:
                    raise Problem(404, "not_found", "Active application not found.")
            related = change.related_application_id
            if change.apply_to_crm:
                event = row.details.get("event")
                if event == "application_confirmation" and target is None:
                    related = create_confirmed_application(crm, row)
                elif event == "interview_invitation" and target is not None:
                    related = prepare_interview(
                        crm, target, change.expected_application_version
                    )
                else:
                    raise Problem(
                        422,
                        "review_action_unavailable",
                        "No supported CRM action for this proposal and target.",
                    )
            if not store.resolve(identifier, change.decision, now=now, related=related):
                raise Problem(
                    409, "review_completed", "This proposal was already reviewed."
                )
        return Response(status_code=204)

    if fixture_sync:

        @router.post("/gmail/fixture-sync")
        def sync_fixtures(crm: Service) -> FixtureResult:
            now = utc_now()
            store = GmailStore(crm.session, crm.repo.owner_id)
            checkpoint, epoch = store.fixture_state(now)
            crm.session.rollback()
            try:
                result = collect(FixtureMailbox(epoch), checkpoint, Criteria(now))
            except (ProviderProtocolError, RetryableProviderError) as exc:
                raise Problem(
                    503,
                    "fixture_sync_failed",
                    "The fictional mailbox could not be processed.",
                ) from exc
            with crm.session.begin():
                try:
                    added = store.apply(
                        checkpoint, result, now=now, fixture_epoch=epoch
                    )
                except StaleSync as exc:
                    raise Problem(
                        409,
                        "sync_conflict",
                        "Another fixture sync finished first. Retry.",
                    ) from exc
            return FixtureResult(added=added, recovered=result.recovered)
