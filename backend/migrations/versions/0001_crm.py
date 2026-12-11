"""Create the local manual CRM schema."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0001_crm"
down_revision = None
branch_labels = None
depends_on = None


def record_columns() -> tuple[sa.Column, ...]:
    return (
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )


def upgrade() -> None:
    op.create_table(
        "companies",
        *record_columns(),
        sa.Column("name", sa.String(160), nullable=False),
        sa.CheckConstraint("length(btrim(name)) > 0", name="company_name_nonempty"),
    )
    op.create_table(
        "applications",
        *record_columns(),
        sa.Column(
            "company_id", sa.Uuid(), sa.ForeignKey("companies.id"), nullable=False
        ),
        sa.Column("role_title", sa.String(160), nullable=False),
        sa.Column("stage", sa.String(20), nullable=False),
        sa.Column("location", sa.String(160), nullable=False),
        sa.Column("salary", sa.Integer()),
        sa.Column("on_hold", sa.Boolean(), nullable=False),
        sa.Column("archived", sa.Boolean(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.CheckConstraint(
            "stage IN ('interested','applied','screening','interviewing','assessment','offered','accepted','rejected','withdrawn')",
            name="application_stage",
        ),
        sa.CheckConstraint(
            "version > 0 AND length(btrim(role_title)) > 0 AND (salary IS NULL OR salary BETWEEN 1 AND 99999999)",
            name="application_valid",
        ),
    )
    op.create_index("ix_applications_company_id", "applications", ["company_id"])
    op.create_index(
        "ix_applications_stage_archive", "applications", ["stage", "archived"]
    )
    op.create_table(
        "tasks",
        *record_columns(),
        sa.Column(
            "application_id",
            sa.Uuid(),
            sa.ForeignKey("applications.id"),
            nullable=False,
        ),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("priority", sa.String(6), nullable=False),
        sa.Column("due_date", sa.Date()),
        sa.Column("due_at", sa.DateTime(timezone=True)),
        sa.Column("completed_at", sa.DateTime(timezone=True)),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.CheckConstraint("priority IN ('high','normal','low')", name="task_priority"),
        sa.CheckConstraint(
            "due_date IS NULL OR due_at IS NULL", name="task_single_deadline"
        ),
        sa.CheckConstraint(
            "version > 0 AND length(btrim(title)) > 0", name="task_valid"
        ),
    )
    op.create_index("ix_tasks_application_id", "tasks", ["application_id"])
    op.create_index(
        "ix_tasks_open_due",
        "tasks",
        ["due_date", "due_at"],
        postgresql_where=sa.text("completed_at IS NULL"),
    )
    op.create_table(
        "application_events",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "application_id",
            sa.Uuid(),
            sa.ForeignKey("applications.id"),
            nullable=False,
        ),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("type", sa.String(32), nullable=False),
        sa.Column("changed_fields", JSONB(), nullable=False),
        sa.Column("stage_before", sa.String(20)),
        sa.Column("stage_after", sa.String(20)),
    )
    op.create_index(
        "ix_application_events_history",
        "application_events",
        ["application_id", "occurred_at", "id"],
    )


def downgrade() -> None:
    op.drop_table("application_events")
    op.drop_table("tasks")
    op.drop_table("applications")
    op.drop_table("companies")
