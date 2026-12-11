from datetime import UTC, date, datetime
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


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


class Company(Record, Base):
    __tablename__ = "companies"
    name: Mapped[str] = mapped_column(String(160))
    __table_args__ = (
        CheckConstraint("length(btrim(name)) > 0", name="company_name_nonempty"),
    )


class Application(Record, Base):
    __tablename__ = "applications"
    company_id: Mapped[UUID] = mapped_column(ForeignKey("companies.id"), index=True)
    company: Mapped[Company] = relationship(lazy="joined")
    role_title: Mapped[str] = mapped_column(String(160))
    stage: Mapped[str] = mapped_column(String(20))
    location: Mapped[str] = mapped_column(String(160))
    salary: Mapped[int | None]
    on_hold: Mapped[bool] = mapped_column(default=False)
    archived: Mapped[bool] = mapped_column(default=False)
    version: Mapped[int] = mapped_column(default=1)
    tasks: Mapped[list[Task]] = relationship(
        back_populates="application", lazy="selectin", order_by="Task.id"
    )
    __table_args__ = (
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


class Task(Record, Base):
    __tablename__ = "tasks"
    application_id: Mapped[UUID] = mapped_column(
        ForeignKey("applications.id"), index=True
    )
    application: Mapped[Application] = relationship(back_populates="tasks")
    title: Mapped[str] = mapped_column(String(120))
    priority: Mapped[str] = mapped_column(String(6))
    due_date: Mapped[date | None]
    due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    version: Mapped[int] = mapped_column(default=1)
    __table_args__ = (
        CheckConstraint("priority IN ('high','normal','low')", name="task_priority"),
        CheckConstraint(
            "due_date IS NULL OR due_at IS NULL", name="task_single_deadline"
        ),
        CheckConstraint("version > 0 AND length(btrim(title)) > 0", name="task_valid"),
        Index(
            "ix_tasks_open_due",
            "due_date",
            "due_at",
            postgresql_where=text("completed_at IS NULL"),
        ),
    )


class ApplicationEvent(Base):
    __tablename__ = "application_events"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    application_id: Mapped[UUID] = mapped_column(ForeignKey("applications.id"))
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now
    )
    type: Mapped[str] = mapped_column(String(32))
    changed_fields: Mapped[list[str]] = mapped_column(JSONB)
    stage_before: Mapped[str | None] = mapped_column(String(20))
    stage_after: Mapped[str | None] = mapped_column(String(20))
    __table_args__ = (
        Index("ix_application_events_history", "application_id", "occurred_at", "id"),
    )
