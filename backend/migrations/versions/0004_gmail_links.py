"""Track owner-confirmed relationships without mutating the CRM."""

import sqlalchemy as sa
from alembic import op

revision = "0004_gmail_links"
down_revision = "0003_gmail_fixture"
branch_labels = None
depends_on = None

OLD = "(status = 'pending' AND decided_at IS NULL) OR (status IN ('approved','dismissed') AND decided_at IS NOT NULL)"
NEW = "(status = 'pending' AND decided_at IS NULL) OR (status IN ('approved','dismissed','corrected') AND decided_at IS NOT NULL)"


def upgrade() -> None:
    op.add_column("gmail_review", sa.Column("related_application_id", sa.Uuid()))
    op.create_foreign_key(
        "fk_gmail_owned_application",
        "gmail_review",
        "applications",
        ["owner_id", "related_application_id"],
        ["owner_id", "id"],
    )
    op.create_index("ix_gmail_review_thread", "gmail_review", ["owner_id", "thread_id"])
    op.drop_constraint("ck_gmail_review_decision", "gmail_review", type_="check")
    op.create_check_constraint("ck_gmail_review_decision", "gmail_review", NEW)
    op.create_check_constraint(
        "ck_gmail_review_link_decision",
        "gmail_review",
        "(status != 'corrected' OR related_application_id IS NOT NULL) AND (related_application_id IS NULL OR status IN ('approved','corrected'))",
    )


def downgrade() -> None:
    connection = op.get_bind()
    connection.execute(sa.text("LOCK TABLE gmail_review IN ACCESS EXCLUSIVE MODE"))
    if connection.scalar(
        sa.text(
            "SELECT EXISTS (SELECT 1 FROM gmail_review WHERE related_application_id IS NOT NULL OR status = 'corrected')"
        )
    ):
        raise RuntimeError(
            "Gmail review links exist; use a verified backup or roll forward"
        )
    op.drop_constraint("ck_gmail_review_link_decision", "gmail_review", type_="check")
    op.drop_constraint("ck_gmail_review_decision", "gmail_review", type_="check")
    op.create_check_constraint("ck_gmail_review_decision", "gmail_review", OLD)
    op.drop_index("ix_gmail_review_thread", table_name="gmail_review")
    op.drop_constraint("fk_gmail_owned_application", "gmail_review", type_="foreignkey")
    op.drop_column("gmail_review", "related_application_id")
