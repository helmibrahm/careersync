from datetime import date, datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKeyConstraint,
    Index,
    String,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from .models import Base, Owned, Record, utc_now


class CVVersion(Record, Owned, Base):
    __tablename__ = "cv_versions"

    name: Mapped[str] = mapped_column(String(160))
    label: Mapped[str] = mapped_column(String(120))
    category: Mapped[str] = mapped_column(String(120))
    filename: Mapped[str] = mapped_column(String(255))
    notes: Mapped[str] = mapped_column(String(4000))
    predecessor_id: Mapped[UUID | None]
    retired: Mapped[bool] = mapped_column(default=False)
    version: Mapped[int] = mapped_column(default=1)

    __table_args__ = (
        UniqueConstraint("owner_id", "id", name="uq_cv_versions_owner_id"),
        ForeignKeyConstraint(
            ["owner_id", "predecessor_id"],
            ["cv_versions.owner_id", "cv_versions.id"],
            name="fk_cv_predecessor",
            ondelete="RESTRICT",
        ),
        CheckConstraint(
            "version > 0 AND length(btrim(name)) > 0 AND length(btrim(label)) > 0 AND length(btrim(category)) > 0 AND predecessor_id IS DISTINCT FROM id",
            name="cv_version_valid",
        ),
        Index("ix_cv_versions_owner_status", "owner_id", "retired", "id"),
        Index("ix_cv_versions_predecessor", "owner_id", "predecessor_id"),
    )


class CVSubmission(Owned, Base):
    __tablename__ = "cv_submissions"

    owner_id: Mapped[UUID] = mapped_column(primary_key=True)
    id: Mapped[UUID] = mapped_column(primary_key=True)
    application_id: Mapped[UUID]
    cv_version_id: Mapped[UUID]
    submitted_on: Mapped[date]
    recorded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now
    )
    name: Mapped[str] = mapped_column(String(160))
    label: Mapped[str] = mapped_column(String(120))
    category: Mapped[str] = mapped_column(String(120))
    filename: Mapped[str] = mapped_column(String(255))
    superseded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    corrects_id: Mapped[UUID | None]

    __table_args__ = (
        ForeignKeyConstraint(
            ["owner_id"], ["owners.id"], name="fk_cv_submission_owner"
        ),
        ForeignKeyConstraint(
            ["owner_id", "application_id"],
            ["applications.owner_id", "applications.id"],
            name="fk_cv_submission_application",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["owner_id", "cv_version_id"],
            ["cv_versions.owner_id", "cv_versions.id"],
            name="fk_cv_submission_version",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["owner_id", "application_id", "corrects_id"],
            [
                "cv_submissions.owner_id",
                "cv_submissions.application_id",
                "cv_submissions.id",
            ],
            name="fk_cv_submission_correction",
            ondelete="RESTRICT",
        ),
        UniqueConstraint(
            "owner_id", "application_id", "id", name="uq_cv_submission_owned_app_id"
        ),
        UniqueConstraint("owner_id", "corrects_id", name="uq_cv_submission_correction"),
        CheckConstraint(
            "corrects_id IS DISTINCT FROM id AND (superseded_at IS NULL OR superseded_at >= recorded_at)",
            name="cv_submission_valid",
        ),
        Index(
            "ix_cv_submission_current",
            "owner_id",
            "application_id",
            "cv_version_id",
            "submitted_on",
            unique=True,
            postgresql_where=text("superseded_at IS NULL"),
        ),
        Index(
            "ix_cv_submission_version", "owner_id", "cv_version_id", "application_id"
        ),
    )


class CVLifecycle(Owned, Base):
    __tablename__ = "cv_lifecycle_events"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    cv_version_id: Mapped[UUID]
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now
    )
    type: Mapped[str] = mapped_column(String(24))

    __table_args__ = (
        ForeignKeyConstraint(
            ["owner_id", "cv_version_id"],
            ["cv_versions.owner_id", "cv_versions.id"],
            name="fk_cv_lifecycle_version",
            ondelete="RESTRICT",
        ),
        CheckConstraint(
            "type IN ('cv_created','cv_revised','cv_retired','cv_restored','cv_metadata_updated')",
            name="cv_lifecycle_type",
        ),
        Index(
            "ix_cv_lifecycle_history", "owner_id", "cv_version_id", "occurred_at", "id"
        ),
    )


class CVSubmissionRequest(Base):
    __tablename__ = "cv_submission_requests"

    owner_id: Mapped[UUID] = mapped_column(primary_key=True)
    id: Mapped[UUID] = mapped_column(primary_key=True)
    application_id: Mapped[UUID]
    submission_id: Mapped[UUID]
    payload: Mapped[dict[str, object]] = mapped_column(JSONB)

    __table_args__ = (
        ForeignKeyConstraint(
            ["owner_id", "application_id", "submission_id"],
            [
                "cv_submissions.owner_id",
                "cv_submissions.application_id",
                "cv_submissions.id",
            ],
            name="fk_cv_request_outcome",
            ondelete="RESTRICT",
        ),
        Index("ix_cv_request_outcome", "owner_id", "application_id", "submission_id"),
    )
