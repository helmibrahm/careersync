from uuid import UUID

from sqlalchemy import select, tuple_
from sqlalchemy.orm import Session, joinedload, undefer

from .models import Application, ApplicationEvent, Company, Task


class CRMRepository:
    def __init__(self, session: Session, owner_id: UUID) -> None:
        self.session = session
        self.owner_id = owner_id

    def company(self, id: UUID) -> Company | None:
        return self.session.scalar(
            select(Company).where(Company.owner_id == self.owner_id, Company.id == id)
        )

    def application(self, id: UUID, *, lock: bool = False) -> Application | None:
        query = select(Application).where(
            Application.owner_id == self.owner_id, Application.id == id
        )
        if lock:
            return self.session.scalar(query.with_for_update(of=Application))
        # The strong ETag and all embedded tasks must come from the same statement snapshot.
        return (
            self.session.scalars(query.options(joinedload(Application.tasks)))
            .unique()
            .one_or_none()
        )

    def hub_application(self, id: UUID) -> Application | None:
        query = (
            select(Application)
            .where(Application.owner_id == self.owner_id, Application.id == id)
            .options(
                undefer(Application.job_description),
                undefer(Application.interview_preparation),
                joinedload(Application.tasks).undefer(Task.round_details),
            )
        )
        return self.session.scalars(query).unique().one_or_none()

    def task(self, application_id: UUID, task_id: UUID) -> Task | None:
        return self.session.scalar(
            select(Task).where(
                Task.owner_id == self.owner_id,
                Task.application_id == application_id,
                Task.id == task_id,
            )
        )

    def applications(self, cursor: UUID | None, limit: int) -> list[Application]:
        query = (
            select(Application)
            .where(Application.owner_id == self.owner_id)
            .order_by(Application.id)
            .limit(limit + 1)
        )
        if cursor is not None:
            query = query.where(Application.id > cursor)
        return list(
            self.session.scalars(query.options(joinedload(Application.tasks))).unique()
        )

    def history(
        self, application_id: UUID, cursor: UUID | None, limit: int
    ) -> list[ApplicationEvent] | None:
        query = select(ApplicationEvent).where(
            ApplicationEvent.owner_id == self.owner_id,
            ApplicationEvent.application_id == application_id,
        )
        if cursor is not None:
            anchor = self.session.scalar(query.where(ApplicationEvent.id == cursor))
            if anchor is None:
                return None
            query = query.where(
                tuple_(ApplicationEvent.occurred_at, ApplicationEvent.id)
                < (anchor.occurred_at, anchor.id)
            )
        return list(
            self.session.scalars(
                query.order_by(
                    ApplicationEvent.occurred_at.desc(), ApplicationEvent.id.desc()
                ).limit(limit + 1)
            )
        )

    def worklist(self) -> list[Task]:
        return list(
            self.session.scalars(
                select(Task)
                .join(Task.application)
                .where(
                    Task.owner_id == self.owner_id,
                    Application.archived.is_(False),
                    Task.completed_at.is_(None),
                    Task.round_status.is_(None)
                    | Task.round_status.in_(("scheduled", "rescheduled")),
                )
            )
        )
