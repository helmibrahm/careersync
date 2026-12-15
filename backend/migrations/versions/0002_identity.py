"""Add owner scoping and private identity/session storage."""

import os

import sqlalchemy as sa
from alembic import context, op

revision = "0002_identity"
down_revision = "0001_crm"
branch_labels = None
depends_on = None

LOCAL_OWNER = "00000000-0000-4000-8000-000000000001"
TABLES = ("companies", "applications", "tasks", "application_events")
RELATIONS = (
    ("applications", "company_id", "companies"),
    ("tasks", "application_id", "applications"),
    ("application_events", "application_id", "applications"),
)


def upgrade() -> None:
    if context.is_offline_mode():
        raise RuntimeError("Owner migration requires an online database")
    adopt = (
        context.get_x_argument(as_dictionary=True).get("adopt_synthetic_local") == "yes"
    )
    if adopt and os.getenv("CAREERSYNC_ENV") == "private":
        raise RuntimeError("Private mode forbids synthetic data adoption")
    connection = op.get_bind()
    connection.execute(
        sa.text(
            "LOCK TABLE companies, applications, tasks, application_events IN ACCESS EXCLUSIVE MODE"
        )
    )
    existing = any(
        connection.execute(
            sa.text(f"SELECT EXISTS (SELECT 1 FROM {table})")
        ).scalar_one()
        for table in TABLES
    )
    if existing and not adopt:
        raise RuntimeError(
            "Nonempty CRM: refuse automatic ownership; see the local synthetic migration procedure"
        )

    op.create_table(
        "identity_users",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("subject", sa.String(255), nullable=False, unique=True),
    )
    op.create_table(
        "owners",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("kind", sa.String(8), nullable=False, unique=True),
        sa.Column(
            "user_id", sa.Uuid(), sa.ForeignKey("identity_users.id"), unique=True
        ),
        sa.CheckConstraint(
            "(kind = 'local' AND user_id IS NULL) OR (kind = 'private' AND user_id IS NOT NULL)",
            name="owner_kind_identity",
        ),
    )
    connection.execute(
        sa.text("INSERT INTO owners(id, kind) VALUES (:id, 'local')"),
        {"id": LOCAL_OWNER},
    )
    for table in TABLES:
        op.add_column(table, sa.Column("owner_id", sa.Uuid()))
        connection.execute(
            sa.text(f"UPDATE {table} SET owner_id = :id"), {"id": LOCAL_OWNER}
        )
        op.alter_column(table, "owner_id", nullable=False)
        op.create_foreign_key(
            f"fk_{table}_owner", table, "owners", ["owner_id"], ["id"]
        )
        op.create_unique_constraint(f"uq_{table}_owner_id", table, ["owner_id", "id"])
    for child, column, parent in RELATIONS:
        op.drop_constraint(f"{child}_{column}_fkey", child, type_="foreignkey")
        op.create_foreign_key(
            f"fk_{child}_owned_parent",
            child,
            parent,
            ["owner_id", column],
            ["owner_id", "id"],
        )

    op.create_table(
        "browser_sessions",
        sa.Column("digest", sa.String(64), primary_key=True),
        sa.Column("owner_id", sa.Uuid(), sa.ForeignKey("owners.id"), nullable=False),
        sa.Column("idle_until", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_browser_sessions_owner_id", "browser_sessions", ["owner_id"])
    op.create_index(
        "ix_browser_sessions_idle_until", "browser_sessions", ["idle_until"]
    )
    op.create_table(
        "oauth_flows",
        sa.Column("state", sa.String(64), primary_key=True),
        sa.Column("binding", sa.String(64), nullable=False),
        sa.Column("nonce", sa.String(64), nullable=False),
        sa.Column("verifier", sa.String(300), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_oauth_flows_expires_at", "oauth_flows", ["expires_at"])
    op.create_table(
        "auth_audit",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("action", sa.String(32), nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_auth_audit_occurred_at", "auth_audit", ["occurred_at"])
    op.create_table(
        "auth_quota",
        sa.Column("name", sa.String(16), primary_key=True),
        sa.Column("bucket", sa.Integer(), nullable=False),
        sa.Column("count", sa.Integer(), nullable=False),
    )


def downgrade() -> None:
    if context.is_offline_mode():
        raise RuntimeError("Owner migration requires an online database")
    connection = op.get_bind()
    connection.execute(
        sa.text(
            "LOCK TABLE owners, companies, applications, tasks, application_events IN ACCESS EXCLUSIVE MODE"
        )
    )
    if connection.execute(
        sa.text("SELECT EXISTS (SELECT 1 FROM owners WHERE kind = 'private')")
    ).scalar_one():
        raise RuntimeError("Refusing to downgrade a provisioned private database")
    for child, column, parent in RELATIONS:
        op.drop_constraint(f"fk_{child}_owned_parent", child, type_="foreignkey")
        op.create_foreign_key(f"{child}_{column}_fkey", child, parent, [column], ["id"])
    for table in reversed(TABLES):
        op.drop_column(table, "owner_id")
    for table in (
        "auth_quota",
        "auth_audit",
        "oauth_flows",
        "browser_sessions",
        "owners",
        "identity_users",
    ):
        op.drop_table(table)
