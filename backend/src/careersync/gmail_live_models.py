"""Private-only Gmail grant and consent transactions."""

from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey, String, Text, delete
from sqlalchemy.orm import Mapped, Session, mapped_column

from .gmail_store import GmailReview, GmailSyncState
from .models import Base


class GmailConnection(Base):
    __tablename__ = "gmail_connections"
    owner_id: Mapped[UUID] = mapped_column(ForeignKey("owners.id"), primary_key=True)
    refresh_ciphertext: Mapped[str | None] = mapped_column(Text)
    refresh_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    connect_id: Mapped[UUID | None]
    connect_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    run_id: Mapped[UUID | None]
    run_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoke_id: Mapped[UUID | None]
    revoke_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revocation: Mapped[str | None] = mapped_column(String(16))
    disconnected: Mapped[bool] = mapped_column(default=False)
    reconnect: Mapped[bool] = mapped_column(default=False)
    error: Mapped[str | None] = mapped_column(String(32))
    processed: Mapped[int] = mapped_column(default=0)
    added: Mapped[int] = mapped_column(default=0)


class GmailConnectFlow(Base):
    __tablename__ = "gmail_connect_flows"
    owner_id: Mapped[UUID] = mapped_column(
        ForeignKey("gmail_connections.owner_id"), primary_key=True
    )
    attempt: Mapped[UUID]
    session_digest: Mapped[str] = mapped_column(String(64))
    state_digest: Mapped[str] = mapped_column(String(64))
    browser_digest: Mapped[str] = mapped_column(String(64))
    nonce_digest: Mapped[str] = mapped_column(String(64))
    verifier: Mapped[str] = mapped_column(Text)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


def delete_imports(db: Session, owner: UUID) -> None:
    db.execute(delete(GmailReview).where(GmailReview.owner_id == owner))
    db.execute(delete(GmailSyncState).where(GmailSyncState.owner_id == owner))


def clear_owner_gmail(db: Session, owner: UUID) -> None:
    db.execute(delete(GmailConnectFlow).where(GmailConnectFlow.owner_id == owner))
    db.execute(delete(GmailConnection).where(GmailConnection.owner_id == owner))
    delete_imports(db, owner)
