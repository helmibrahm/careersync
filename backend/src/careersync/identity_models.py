from datetime import datetime
from uuid import UUID

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from .models import Base, utc_now

LOCAL_OWNER = UUID("00000000-0000-4000-8000-000000000001")


class User(Base):
    __tablename__ = "identity_users"
    id: Mapped[UUID] = mapped_column(primary_key=True)
    subject: Mapped[str] = mapped_column(String(255), unique=True)


class Owner(Base):
    __tablename__ = "owners"
    id: Mapped[UUID] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(8), unique=True)
    user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("identity_users.id"), unique=True
    )
    __table_args__ = (
        CheckConstraint(
            "(kind = 'local' AND user_id IS NULL) OR (kind = 'private' AND user_id IS NOT NULL)",
            name="owner_kind_identity",
        ),
    )


class BrowserSession(Base):
    __tablename__ = "browser_sessions"
    digest: Mapped[str] = mapped_column(String(64), primary_key=True)
    owner_id: Mapped[UUID] = mapped_column(ForeignKey("owners.id"), index=True)
    idle_until: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class OAuthFlow(Base):
    __tablename__ = "oauth_flows"
    state: Mapped[str] = mapped_column(String(64), primary_key=True)
    binding: Mapped[str] = mapped_column(String(64))
    nonce: Mapped[str] = mapped_column(String(64))
    verifier: Mapped[str] = mapped_column(String(300))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class AuthAudit(Base):
    __tablename__ = "auth_audit"
    id: Mapped[int] = mapped_column(primary_key=True)
    action: Mapped[str] = mapped_column(String(32))
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, index=True
    )


class AuthQuota(Base):
    __tablename__ = "auth_quota"
    name: Mapped[str] = mapped_column(String(16), primary_key=True)
    bucket: Mapped[int]
    count: Mapped[int]
