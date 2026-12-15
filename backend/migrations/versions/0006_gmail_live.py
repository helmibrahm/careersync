"""Persist private Gmail grants without altering fixture or sign-in data."""

import sqlalchemy as sa
from alembic import op

revision = "0006_gmail_live"
down_revision = "0005_gmail_fixture_epoch"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "gmail_connections",
        sa.Column("owner_id", sa.Uuid(), sa.ForeignKey("owners.id"), primary_key=True),
        sa.Column("refresh_ciphertext", sa.Text()),
        sa.Column("refresh_until", sa.DateTime(timezone=True)),
        sa.Column("connect_id", sa.Uuid()),
        sa.Column("connect_until", sa.DateTime(timezone=True)),
        sa.Column("run_id", sa.Uuid()),
        sa.Column("run_until", sa.DateTime(timezone=True)),
        sa.Column("revoke_id", sa.Uuid()),
        sa.Column("revoke_until", sa.DateTime(timezone=True)),
        sa.Column("revocation", sa.String(16)),
        sa.Column("disconnected", sa.Boolean(), nullable=False),
        sa.Column("reconnect", sa.Boolean(), nullable=False),
        sa.Column("error", sa.String(32)),
        sa.Column("processed", sa.Integer(), nullable=False),
        sa.Column("added", sa.Integer(), nullable=False),
    )
    op.create_table(
        "gmail_connect_flows",
        sa.Column(
            "owner_id",
            sa.Uuid(),
            sa.ForeignKey("gmail_connections.owner_id"),
            primary_key=True,
        ),
        sa.Column("attempt", sa.Uuid(), nullable=False),
        sa.Column("session_digest", sa.String(64), nullable=False),
        sa.Column("state_digest", sa.String(64), nullable=False),
        sa.Column("browser_digest", sa.String(64), nullable=False),
        sa.Column("nonce_digest", sa.String(64), nullable=False),
        sa.Column("verifier", sa.Text(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    db = op.get_bind()
    db.execute(
        sa.text(
            "LOCK TABLE gmail_connections, gmail_connect_flows IN ACCESS EXCLUSIVE MODE"
        )
    )
    if db.scalar(sa.text("SELECT EXISTS (SELECT 1 FROM owners WHERE kind='private')")):
        raise RuntimeError(
            "Cannot downgrade a provisioned private database; roll forward or restore a verified backup"
        )
    op.drop_table("gmail_connect_flows")
    op.drop_table("gmail_connections")
