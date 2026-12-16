"""Categorize existing CRM tasks without inferring a category from titles."""

import sqlalchemy as sa
from alembic import op

revision = "0006_task_category"
down_revision = "0005_gmail_fixture_epoch"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "tasks",
        sa.Column("category", sa.String(24), server_default="general", nullable=False),
    )
    op.create_check_constraint(
        "task_category",
        "tasks",
        "category IN ('general','recruiter_follow_up','interview_preparation',"
        "'interview','assessment','document_submission','application_deadline')",
    )
    op.create_check_constraint(
        "task_interview_time", "tasks", "category <> 'interview' OR due_at IS NOT NULL"
    )


def downgrade() -> None:
    op.drop_constraint("task_interview_time", "tasks", type_="check")
    op.drop_constraint("task_category", "tasks", type_="check")
    op.drop_column("tasks", "category")
