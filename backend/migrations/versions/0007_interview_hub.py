"""Add private interview workspace snapshots and extend the existing task rows."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0007_interview_hub"
down_revision = "0006_task_category"
branch_labels = None
depends_on = None

INTERVIEW_TIME = "category <> 'interview' OR due_at IS NOT NULL"
ROUND_SHAPE = """round_details IS NULL OR (category = 'interview' AND due_date IS NULL
AND coalesce(round_details->>'status', '') IN ('planned','scheduled','rescheduled','completed','cancelled')
AND (round_details->>'status' <> 'planned' OR due_at IS NULL)
AND (round_details->>'status' IN ('planned','cancelled') OR due_at IS NOT NULL)
AND ((round_details->>'status' = 'completed') = (completed_at IS NOT NULL)))"""


def upgrade() -> None:
    for column in ("job_description", "interview_preparation"):
        op.add_column("applications", sa.Column(column, JSONB(none_as_null=True)))
    op.add_column("tasks", sa.Column("round_details", JSONB(none_as_null=True)))
    op.add_column(
        "application_events", sa.Column("interview_schedule", JSONB(none_as_null=True))
    )
    op.drop_constraint("task_interview_time", "tasks", type_="check")
    op.create_check_constraint(
        "task_interview_time", "tasks", INTERVIEW_TIME + " OR round_details IS NOT NULL"
    )
    op.create_check_constraint("task_round_shape", "tasks", ROUND_SHAPE)


def downgrade() -> None:
    connection = op.get_bind()
    if connection.execute(
        sa.text("""SELECT EXISTS (
        SELECT 1 FROM applications WHERE job_description IS NOT NULL OR interview_preparation IS NOT NULL
        UNION ALL SELECT 1 FROM tasks WHERE round_details IS NOT NULL
        UNION ALL SELECT 1 FROM application_events WHERE interview_schedule IS NOT NULL
    )""")
    ).scalar_one():
        raise RuntimeError(
            "Refuse to discard saved Interview Hub data during downgrade"
        )
    op.drop_column("application_events", "interview_schedule")
    op.drop_constraint("task_round_shape", "tasks", type_="check")
    op.drop_constraint("task_interview_time", "tasks", type_="check")
    op.drop_column("tasks", "round_details")
    op.create_check_constraint("task_interview_time", "tasks", INTERVIEW_TIME)
    for column in ("interview_preparation", "job_description"):
        op.drop_column("applications", column)
