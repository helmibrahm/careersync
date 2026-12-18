"""Add the owner-scoped CV version registry."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0008_cv_versions"
down_revision = "0007_interview_hub"
branch_labels = None


def upgrade() -> None:
    op.create_table(
        "cv_versions",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("owner_id", sa.Uuid(), sa.ForeignKey("owners.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("label", sa.String(120), nullable=False),
        sa.Column("category", sa.String(120), nullable=False),
        sa.Column("filename", sa.String(255), nullable=False),
        sa.Column("notes", sa.String(4000), nullable=False),
        sa.Column("predecessor_id", sa.Uuid()),
        sa.Column("retired", sa.Boolean(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.UniqueConstraint("owner_id", "id", name="uq_cv_versions_owner_id"),
        sa.ForeignKeyConstraint(
            ["owner_id", "predecessor_id"],
            ["cv_versions.owner_id", "cv_versions.id"],
            name="fk_cv_predecessor",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "version > 0 AND length(btrim(name)) > 0 AND length(btrim(label)) > 0 AND length(btrim(category)) > 0 AND predecessor_id IS DISTINCT FROM id",
            name="cv_version_valid",
        ),
    )
    op.create_index(
        "ix_cv_versions_owner_status", "cv_versions", ["owner_id", "retired", "id"]
    )
    op.create_index(
        "ix_cv_versions_predecessor", "cv_versions", ["owner_id", "predecessor_id"]
    )

    op.create_table(
        "cv_submissions",
        sa.Column("owner_id", sa.Uuid(), primary_key=True),
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("application_id", sa.Uuid(), nullable=False),
        sa.Column("cv_version_id", sa.Uuid(), nullable=False),
        sa.Column("submitted_on", sa.Date(), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("label", sa.String(120), nullable=False),
        sa.Column("category", sa.String(120), nullable=False),
        sa.Column("filename", sa.String(255), nullable=False),
        sa.Column("superseded_at", sa.DateTime(timezone=True)),
        sa.Column("corrects_id", sa.Uuid()),
        sa.ForeignKeyConstraint(
            ["owner_id"], ["owners.id"], name="fk_cv_submission_owner"
        ),
        sa.ForeignKeyConstraint(
            ["owner_id", "application_id"],
            ["applications.owner_id", "applications.id"],
            name="fk_cv_submission_application",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["owner_id", "cv_version_id"],
            ["cv_versions.owner_id", "cv_versions.id"],
            name="fk_cv_submission_version",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["owner_id", "application_id", "corrects_id"],
            [
                "cv_submissions.owner_id",
                "cv_submissions.application_id",
                "cv_submissions.id",
            ],
            name="fk_cv_submission_correction",
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "owner_id", "application_id", "id", name="uq_cv_submission_owned_app_id"
        ),
        sa.UniqueConstraint(
            "owner_id", "corrects_id", name="uq_cv_submission_correction"
        ),
        sa.CheckConstraint(
            "corrects_id IS DISTINCT FROM id AND (superseded_at IS NULL OR superseded_at >= recorded_at)",
            name="cv_submission_valid",
        ),
    )
    op.create_index(
        "ix_cv_submission_current",
        "cv_submissions",
        ["owner_id", "application_id", "cv_version_id", "submitted_on"],
        unique=True,
        postgresql_where=sa.text("superseded_at IS NULL"),
    )
    op.create_index(
        "ix_cv_submission_version",
        "cv_submissions",
        ["owner_id", "cv_version_id", "application_id"],
    )

    op.create_table(
        "cv_lifecycle_events",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("owner_id", sa.Uuid(), sa.ForeignKey("owners.id"), nullable=False),
        sa.Column("cv_version_id", sa.Uuid(), nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("type", sa.String(24), nullable=False),
        sa.ForeignKeyConstraint(
            ["owner_id", "cv_version_id"],
            ["cv_versions.owner_id", "cv_versions.id"],
            name="fk_cv_lifecycle_version",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "type IN ('cv_created','cv_revised','cv_retired','cv_restored','cv_metadata_updated')",
            name="cv_lifecycle_type",
        ),
    )
    op.create_index(
        "ix_cv_lifecycle_history",
        "cv_lifecycle_events",
        ["owner_id", "cv_version_id", "occurred_at", "id"],
    )

    op.create_table(
        "cv_submission_requests",
        sa.Column("owner_id", sa.Uuid(), primary_key=True),
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("application_id", sa.Uuid(), nullable=False),
        sa.Column("submission_id", sa.Uuid(), nullable=False),
        sa.Column("payload", JSONB(), nullable=False),
        sa.ForeignKeyConstraint(
            ["owner_id", "application_id", "submission_id"],
            [
                "cv_submissions.owner_id",
                "cv_submissions.application_id",
                "cv_submissions.id",
            ],
            name="fk_cv_request_outcome",
            ondelete="RESTRICT",
        ),
    )
    op.create_index(
        "ix_cv_request_outcome",
        "cv_submission_requests",
        ["owner_id", "application_id", "submission_id"],
    )


def downgrade() -> None:
    op.execute("LOCK TABLE cv_versions IN SHARE ROW EXCLUSIVE MODE")
    rows = op.get_bind().scalar(sa.text("SELECT EXISTS (SELECT 1 FROM cv_versions)"))
    if rows:
        raise RuntimeError("Refusing to discard saved CV versions.")
    op.drop_table("cv_lifecycle_events")
    op.drop_table("cv_submission_requests")
    op.drop_table("cv_submissions")
    op.drop_table("cv_versions")
