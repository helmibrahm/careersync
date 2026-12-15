"""Add owner-scoped Gmail fixture review and cursor persistence."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0003_gmail_fixture"
down_revision = "0002_identity"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "gmail_sync_state",
        sa.Column("owner_id", sa.Uuid(), sa.ForeignKey("owners.id"), primary_key=True),
        sa.Column("checkpoint", sa.String(2048), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("recovered", sa.Boolean(), nullable=False),
    )
    op.create_table(
        "gmail_review",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("owner_id", sa.Uuid(), sa.ForeignKey("owners.id"), nullable=False),
        sa.Column("message_id", sa.String(160), nullable=False),
        sa.Column("thread_id", sa.String(160), nullable=False),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("direction", sa.String(8), nullable=False),
        sa.Column("status", sa.String(12), nullable=False),
        sa.Column("decided_at", sa.DateTime(timezone=True)),
        sa.Column("details", postgresql.JSONB(), nullable=False),
        sa.UniqueConstraint("owner_id", "message_id", name="uq_gmail_owner_message"),
        sa.CheckConstraint(
            "direction IN ('incoming', 'sent')", name="ck_gmail_direction"
        ),
        sa.CheckConstraint(
            "(status = 'pending' AND decided_at IS NULL) OR (status IN ('approved','dismissed') AND decided_at IS NOT NULL)",
            name="ck_gmail_review_decision",
        ),
    )
    op.create_index(
        "ix_gmail_review_queue",
        "gmail_review",
        ["owner_id", "status", "received_at", "id"],
    )
    op.create_index(
        "ix_gmail_review_expiry", "gmail_review", ["owner_id", "expires_at"]
    )


def downgrade() -> None:
    connection = op.get_bind()
    connection.execute(
        sa.text("LOCK TABLE gmail_sync_state, gmail_review IN ACCESS EXCLUSIVE MODE")
    )
    if connection.scalar(
        sa.text(
            "SELECT EXISTS (SELECT 1 FROM gmail_sync_state) OR EXISTS (SELECT 1 FROM gmail_review)"
        )
    ):
        raise RuntimeError(
            "Gmail fixture data exists; use a verified backup or roll forward"
        )
    op.drop_table("gmail_review")
    op.drop_table("gmail_sync_state")
