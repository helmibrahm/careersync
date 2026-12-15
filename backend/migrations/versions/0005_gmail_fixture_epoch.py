"""Keep a fixture's timeline fixed across sync and checkpoint recovery."""

import sqlalchemy as sa
from alembic import op

revision = "0005_gmail_fixture_epoch"
down_revision = "0004_gmail_links"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "gmail_sync_state", sa.Column("fixture_epoch", sa.DateTime(timezone=True))
    )
    # Older fixture databases have no original epoch. Never bring back expired fixtures.
    op.execute(
        "UPDATE gmail_sync_state SET fixture_epoch = updated_at - interval '30 days'"
    )
    op.alter_column("gmail_sync_state", "fixture_epoch", nullable=False)


def downgrade() -> None:
    conn = op.get_bind()
    conn.execute(sa.text("LOCK TABLE gmail_sync_state IN ACCESS EXCLUSIVE MODE"))
    if conn.scalar(sa.text("SELECT EXISTS (SELECT 1 FROM gmail_sync_state)")):
        raise RuntimeError(
            "Gmail fixture data exists; use a verified backup or roll forward"
        )
    op.drop_column("gmail_sync_state", "fixture_epoch")
