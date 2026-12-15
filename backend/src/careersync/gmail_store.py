"""PostgreSQL persistence for fixture-only proposals. No mailbox credentials."""

from datetime import datetime, timedelta
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    String,
    UniqueConstraint,
    delete,
    select,
    update,
)
from sqlalchemy.dialects.postgresql import JSONB, insert
from sqlalchemy.orm import Mapped, Session, mapped_column

from .gmail_sync import Collection
from .identity_models import Owner
from .models import Base, Owned, utc_now


class GmailSyncState(Owned, Base):
    __tablename__ = "gmail_sync_state"
    owner_id: Mapped[UUID] = mapped_column(ForeignKey("owners.id"), primary_key=True)
    checkpoint: Mapped[str] = mapped_column(String(2048))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    fixture_epoch: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    recovered: Mapped[bool]


class GmailReview(Owned, Base):
    __tablename__ = "gmail_review"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    message_id: Mapped[str] = mapped_column(String(160))
    thread_id: Mapped[str] = mapped_column(String(160))
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    direction: Mapped[str] = mapped_column(String(8))
    status: Mapped[str] = mapped_column(String(12))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    details: Mapped[dict[str, str]] = mapped_column(JSONB)
    related_application_id: Mapped[UUID | None]
    __table_args__ = (
        UniqueConstraint("owner_id", "message_id", name="uq_gmail_owner_message"),
        CheckConstraint("direction IN ('incoming', 'sent')", name="ck_gmail_direction"),
        CheckConstraint(
            "(status = 'pending' AND decided_at IS NULL) OR (status IN ('approved','dismissed','corrected') AND decided_at IS NOT NULL)",
            name="ck_gmail_review_decision",
        ),
        CheckConstraint(
            "(status != 'corrected' OR related_application_id IS NOT NULL) AND (related_application_id IS NULL OR status IN ('approved','corrected'))",
            name="ck_gmail_review_link_decision",
        ),
        ForeignKeyConstraint(
            ["owner_id", "related_application_id"],
            ["applications.owner_id", "applications.id"],
            name="fk_gmail_owned_application",
        ),
        Index("ix_gmail_review_queue", "owner_id", "status", "received_at", "id"),
        Index("ix_gmail_review_expiry", "owner_id", "expires_at"),
        Index("ix_gmail_review_thread", "owner_id", "thread_id"),
    )


class StaleSync(Exception):
    """A different run already advanced the checkpoint."""


class GmailStore:
    """Caller provides trusted owner context and commits a caller-owned transaction."""

    def __init__(self, db: Session, owner: UUID, *, retention_days: int = 30):
        if not 1 <= retention_days <= 30:
            raise ValueError("Retention must be between one and 30 days")
        self.db, self.owner, self.ttl = db, owner, timedelta(days=retention_days)

    def checkpoint(self) -> str | None:
        return self.db.scalar(
            select(GmailSyncState.checkpoint).where(
                GmailSyncState.owner_id == self.owner
            )
        )

    def fixture_state(self, now: datetime) -> tuple[str | None, datetime]:
        state = self.db.get(GmailSyncState, self.owner)
        return (state.checkpoint, state.fixture_epoch) if state else (None, now)

    def items(self, *, now: datetime | None = None) -> list[GmailReview]:
        return list(
            self.db.scalars(
                select(GmailReview)
                .where(
                    GmailReview.owner_id == self.owner,
                    GmailReview.expires_at > (now or utc_now()),
                )
                .order_by(GmailReview.received_at.desc(), GmailReview.id.desc())
                .limit(100)
            )
        )

    def item(
        self, identifier: UUID, *, now: datetime | None = None, lock: bool = False
    ) -> GmailReview | None:
        query = select(GmailReview).where(
            GmailReview.owner_id == self.owner,
            GmailReview.id == identifier,
            GmailReview.expires_at > (now or utc_now()),
        )
        return self.db.scalar(query.with_for_update() if lock else query)

    def lock_owner(self) -> None:
        # Serialize Gmail writers without blocking the owner key-share lock used
        # by CRM foreign-key checks while a manual edit holds the application row.
        self.db.execute(
            select(Owner.id)
            .where(Owner.id == self.owner)
            .with_for_update(key_share=True)
        ).scalar_one()

    def resolve(
        self,
        identifier: UUID,
        decision: str,
        *,
        now: datetime,
        related: UUID | None = None,
    ) -> bool:
        if (
            decision not in {"approved", "dismissed", "corrected"}
            or decision == "dismissed"
            and related is not None
            or decision == "corrected"
            and related is None
        ):
            raise ValueError("Unsupported review decision")
        return (
            self.db.scalar(
                update(GmailReview)
                .where(
                    GmailReview.owner_id == self.owner,
                    GmailReview.id == identifier,
                    GmailReview.status == "pending",
                    GmailReview.expires_at > now,
                )
                .values(status=decision, decided_at=now, related_application_id=related)
                .returning(GmailReview.id)
            )
            is not None
        )

    def apply(
        self,
        expected: str | None,
        result: Collection,
        *,
        now: datetime,
        fixture_epoch: datetime | None = None,
    ) -> int:
        # Lock an existing owner even for the first run when no state row exists.
        self.lock_owner()
        if self.checkpoint() != expected:
            raise StaleSync
        self.db.execute(
            delete(GmailReview).where(
                GmailReview.owner_id == self.owner, GmailReview.expires_at <= now
            )
        )
        if result.deleted_ids:
            self.db.execute(
                delete(GmailReview).where(
                    GmailReview.owner_id == self.owner,
                    GmailReview.status == "pending",
                    GmailReview.message_id.in_(result.deleted_ids),
                )
            )
        inserted = 0
        deleted = set(result.deleted_ids)
        for row in result.proposals:
            if row.message_id in deleted or not now - self.ttl < row.received_at <= now:
                continue
            event = row.event
            if not event.requires_review:
                continue
            details = {"event": event.event}
            for key, value in (
                ("company", event.company),
                ("position", event.position),
                ("reference", event.reference),
                (
                    "interview_at",
                    event.interview_at.isoformat() if event.interview_at else None,
                ),
                (
                    "assessment_due",
                    event.assessment_due.isoformat() if event.assessment_due else None,
                ),
                ("requested_action", event.requested_action),
            ):
                if value is not None:
                    details[key] = value
            statement = (
                insert(GmailReview)
                .values(
                    owner_id=self.owner,
                    message_id=row.message_id,
                    thread_id=row.thread_id,
                    received_at=row.received_at,
                    expires_at=row.received_at + self.ttl,
                    direction=row.direction,
                    status="pending",
                    details=details,
                )
                .on_conflict_do_nothing(constraint="uq_gmail_owner_message")
                .returning(GmailReview.id)
            )
            if self.db.scalar(statement) is not None:
                inserted += 1
        values = dict(
            checkpoint=result.checkpoint, updated_at=now, recovered=result.recovered
        )
        self.db.execute(
            insert(GmailSyncState)
            .values(owner_id=self.owner, fixture_epoch=fixture_epoch or now, **values)
            .on_conflict_do_update(
                index_elements=[GmailSyncState.owner_id],
                set_=values,
            )
        )
        return inserted
