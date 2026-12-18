from datetime import date
from typing import Literal
from uuid import UUID

from sqlalchemy import and_, func, or_, select

from .cv_models import CVLifecycle, CVSubmission, CVSubmissionRequest, CVVersion
from .models import Application
from .repository import CRMRepository

CVStatus = Literal["all", "active", "retired"]


class CVRepository:
    def __init__(self, crm: CRMRepository) -> None:
        self.session, self.owner_id = crm.session, crm.owner_id

    def version(self, id: UUID, *, lock: bool = False) -> CVVersion | None:
        statement = select(CVVersion).where(
            CVVersion.owner_id == self.owner_id, CVVersion.id == id
        )
        return self.session.scalar(statement.with_for_update() if lock else statement)

    def versions(
        self, status: CVStatus, search: str, cursor: UUID | None, limit: int
    ) -> list[CVVersion]:
        query = select(CVVersion).where(CVVersion.owner_id == self.owner_id)
        if status != "all":
            query = query.where(CVVersion.retired == (status == "retired"))
        if search:
            query = query.where(
                or_(
                    *(
                        field.icontains(search, autoescape=True)
                        for field in (
                            CVVersion.name,
                            CVVersion.label,
                            CVVersion.category,
                            CVVersion.filename,
                        )
                    )
                )
            )
        if cursor:
            query = query.where(CVVersion.id > cursor)
        return list(self.session.scalars(query.order_by(CVVersion.id).limit(limit + 1)))

    def submission_request(self, id: UUID) -> CVSubmissionRequest | None:
        return self.session.get(CVSubmissionRequest, (self.owner_id, id))

    def submission(self, id: UUID) -> CVSubmission | None:
        return self.session.get(CVSubmission, (self.owner_id, id))

    def duplicate(self, app: UUID, version: UUID, date: date) -> CVSubmission | None:
        return self.session.scalar(
            select(CVSubmission).where(
                CVSubmission.owner_id == self.owner_id,
                CVSubmission.application_id == app,
                CVSubmission.cv_version_id == version,
                CVSubmission.submitted_on == date,
                CVSubmission.superseded_at.is_(None),
            )
        )

    def has_submissions(self, app: UUID) -> bool:
        return bool(
            self.session.scalar(
                select(
                    select(CVSubmission.id)
                    .where(
                        CVSubmission.owner_id == self.owner_id,
                        CVSubmission.application_id == app,
                    )
                    .exists()
                )
            )
        )

    def history(self, app: UUID) -> tuple[int, list[tuple[CVSubmission, bool]]] | None:
        # A single MVCC statement keeps the submission list and application ETag coherent.
        query = (
            select(Application.version, CVSubmission, CVVersion.retired)
            .select_from(Application)
            .outerjoin(
                CVSubmission,
                and_(
                    CVSubmission.owner_id == Application.owner_id,
                    CVSubmission.application_id == Application.id,
                ),
            )
            .outerjoin(
                CVVersion,
                and_(
                    CVVersion.owner_id == CVSubmission.owner_id,
                    CVVersion.id == CVSubmission.cv_version_id,
                ),
            )
            .where(Application.owner_id == self.owner_id, Application.id == app)
            .order_by(
                CVSubmission.submitted_on.desc(),
                CVSubmission.recorded_at.desc(),
                CVSubmission.id.desc(),
            )
        )
        results = self.session.execute(query).all()
        if not results:
            return None
        return results[0][0], [
            (row, bool(retired)) for _, row, retired in results if row is not None
        ]

    def counts(self, ids: list[UUID]) -> dict[UUID, int]:
        query = (
            select(
                CVSubmission.cv_version_id,
                func.count(CVSubmission.application_id.distinct()),
            )
            .where(
                CVSubmission.owner_id == self.owner_id,
                CVSubmission.cv_version_id.in_(ids),
                CVSubmission.superseded_at.is_(None),
            )
            .group_by(CVSubmission.cv_version_id)
        )
        return {id: count for id, count in self.session.execute(query)}

    def associated(
        self, id: UUID, cursor: UUID | None, limit: int
    ) -> list[Application]:
        link = (
            select(CVSubmission.id)
            .where(
                CVSubmission.owner_id == self.owner_id,
                CVSubmission.application_id == Application.id,
                CVSubmission.cv_version_id == id,
                CVSubmission.superseded_at.is_(None),
            )
            .exists()
        )
        query = select(Application).where(Application.owner_id == self.owner_id, link)
        if cursor is not None:
            query = query.where(Application.id > cursor)
        return list(
            self.session.scalars(query.order_by(Application.id).limit(limit + 1))
        )

    def lifecycle(self, id: UUID) -> list[CVLifecycle]:
        query = (
            select(CVLifecycle)
            .where(
                CVLifecycle.owner_id == self.owner_id, CVLifecycle.cv_version_id == id
            )
            .order_by(CVLifecycle.occurred_at.desc(), CVLifecycle.id.desc())
            .limit(100)
        )
        return list(self.session.scalars(query))
