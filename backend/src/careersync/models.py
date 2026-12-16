from datetime import UTC, date, datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    String,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import (
    DeclarativeBase,
    Mapped,
    column_property,
    mapped_column,
    relationship,
)


def utc_now() -> datetime:
    return datetime.now(UTC)


class Base(DeclarativeBase):
    pass


class Record:
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now
    )


class Owned:
    owner_id: Mapped[UUID] = mapped_column(ForeignKey("owners.id"))


class Company(Record, Owned, Base):
    __tablename__ = "companies"
    name: Mapped[str] = mapped_column(String(160))
    __table_args__ = (
        UniqueConstraint("owner_id", "id", name="uq_companies_owner_id"),
        CheckConstraint("length(btrim(name)) > 0", name="company_name_nonempty"),
    )


class Application(Record, Owned, Base):
    __tablename__ = "applications"
    company_id: Mapped[UUID] = mapped_column(index=True)
    company: Mapped[Company] = relationship(lazy="joined")
    role_title: Mapped[str] = mapped_column(String(160))
    stage: Mapped[str] = mapped_column(String(20))
    location: Mapped[str] = mapped_column(String(160))
    salary: Mapped[int | None]
    on_hold: Mapped[bool] = mapped_column(default=False)
    archived: Mapped[bool] = mapped_column(default=False)
    version: Mapped[int] = mapped_column(default=1)
    job_description: Mapped[dict[str, object] | None] = mapped_column(
        JSONB(none_as_null=True), deferred=True
    )
    interview_preparation: Mapped[dict[str, object] | None] = mapped_column(
        JSONB(none_as_null=True), deferred=True
    )
    tasks: Mapped[list[Task]] = relationship(
        back_populates="application", lazy="selectin", order_by="Task.id"
    )
    __table_args__ = (
        UniqueConstraint("owner_id", "id", name="uq_applications_owner_id"),
        ForeignKeyConstraint(
            ["owner_id", "company_id"],
            ["companies.owner_id", "companies.id"],
            name="fk_applications_owned_parent",
        ),
        CheckConstraint(
            "stage IN ('interested','applied','screening','interviewing','assessment','offered','accepted','rejected','withdrawn')",
            name="application_stage",
        ),
        CheckConstraint(
            "version > 0 AND length(btrim(role_title)) > 0 AND (salary IS NULL OR salary BETWEEN 1 AND 99999999)",
            name="application_valid",
        ),
        Index("ix_applications_stage_archive", "stage", "archived"),
    )


class Task(Record, Owned, Base):
    __tablename__ = "tasks"
    application_id: Mapped[UUID] = mapped_column(index=True)
    application: Mapped[Application] = relationship(back_populates="tasks")
    title: Mapped[str] = mapped_column(String(120))
    category: Mapped[str] = mapped_column(String(24), server_default="general")
    round_details: Mapped[dict[str, object] | None] = mapped_column(
        JSONB(none_as_null=True), deferred=True
    )
    round_status = column_property(round_details["status"].astext)
    priority: Mapped[str] = mapped_column(String(6))
    due_date: Mapped[date | None]
    due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    version: Mapped[int] = mapped_column(default=1)
    __table_args__ = (
        UniqueConstraint("owner_id", "id", name="uq_tasks_owner_id"),
        ForeignKeyConstraint(
            ["owner_id", "application_id"],
            ["applications.owner_id", "applications.id"],
            name="fk_tasks_owned_parent",
        ),
        CheckConstraint("priority IN ('high','normal','low')", name="task_priority"),
        CheckConstraint(
            "category IN ('general','recruiter_follow_up','interview_preparation',"
            "'interview','assessment','document_submission','application_deadline')",
            name="task_category",
        ),
        CheckConstraint(
            "category <> 'interview' OR due_at IS NOT NULL OR round_details IS NOT NULL",
            name="task_interview_time",
        ),
        CheckConstraint(
            "due_date IS NULL OR due_at IS NULL", name="task_single_deadline"
        ),
        CheckConstraint(
            """round_details IS NULL OR (category = 'interview' AND due_date IS NULL
AND coalesce(round_details->>'status', '') IN ('planned','scheduled','rescheduled','completed','cancelled')
AND (round_details->>'status' <> 'planned' OR due_at IS NULL)
AND (round_details->>'status' IN ('planned','cancelled') OR due_at IS NOT NULL)
AND ((round_details->>'status' = 'completed') = (completed_at IS NOT NULL)))""",
            name="task_round_shape",
        ),
        CheckConstraint("version > 0 AND length(btrim(title)) > 0", name="task_valid"),
        Index(
            "ix_tasks_open_due",
            "due_date",
            "due_at",
            postgresql_where=text("completed_at IS NULL"),
        ),
    )


class ApplicationEvent(Owned, Base):
    __tablename__ = "application_events"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    application_id: Mapped[UUID] = mapped_column()
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now
    )
    type: Mapped[str] = mapped_column(String(32))
    changed_fields: Mapped[list[str]] = mapped_column(JSONB)
    interview_schedule: Mapped[dict[str, str | None] | None] = mapped_column(
        JSONB(none_as_null=True)
    )
    stage_before: Mapped[str | None] = mapped_column(String(20))
    stage_after: Mapped[str | None] = mapped_column(String(20))
    __table_args__ = (
        UniqueConstraint("owner_id", "id", name="uq_application_events_owner_id"),
        ForeignKeyConstraint(
            ["owner_id", "application_id"],
            ["applications.owner_id", "applications.id"],
            name="fk_application_events_owned_parent",
        ),
        Index("ix_application_events_history", "application_id", "occurred_at", "id"),
    )
