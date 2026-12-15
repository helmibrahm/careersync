"""Offline administrator operations; never available via HTTP."""

import argparse
import os
import sys
from getpass import getpass
from uuid import uuid4

from sqlalchemy import create_engine, delete, select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from .auth import audit
from .auth_config import private_settings
from .config import private_database_url
from .gmail_live_models import clear_owner_gmail
from .google_identity import SUBJECT
from .identity_models import BrowserSession, OAuthFlow, Owner, User


class AdminError(Exception):
    pass


def bind_owner(db: Session, subject: str, *, replace: bool) -> None:
    if not SUBJECT.fullmatch(subject):
        raise AdminError("Invalid Google subject")
    # Enrollment and replacement are serialized, including the absent-owner case.
    db.execute(text("LOCK TABLE owners IN EXCLUSIVE MODE"))
    owner = db.scalar(select(Owner).where(Owner.kind == "private"))
    if (owner is not None) != replace:
        raise AdminError("Operation does not match the current enrollment state")
    db.execute(delete(OAuthFlow))
    db.execute(delete(BrowserSession))
    if owner is None:
        user = User(id=uuid4(), subject=subject)
        db.add(user)
        db.flush()
        db.add(Owner(id=uuid4(), kind="private", user_id=user.id))
    else:
        existing = db.get(User, owner.user_id)
        if existing is None:
            raise AdminError("Owner identity is missing; restore a verified backup")
        existing.subject = subject
        clear_owner_gmail(db, owner.id)
    audit(db, "owner_replaced" if replace else "owner_enrolled")


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Enroll or recover the private CareerSync owner offline"
    )
    parser.add_argument("action", choices=("enroll", "replace"))
    args = parser.parse_args()
    if not sys.stdin.isatty():
        parser.exit(2, "An interactive local administrator console is required.\n")
    if (
        input(
            "Stop the private API and confirm the synthetic/private target database. Type OFFLINE to proceed: "
        )
        != "OFFLINE"
    ):
        parser.exit(2, "No changes made.\n")
    subject = getpass("Verified Google subject (hidden): ")
    if subject != getpass("Confirm subject (hidden): "):
        parser.exit(2, "Subjects did not match. No changes made.\n")
    if os.getenv("CAREERSYNC_ENV") != "private":
        parser.exit(2, "Owner administration requires private mode.\n")
    private_settings()
    engine = create_engine(private_database_url(), hide_parameters=True)
    try:
        with Session(engine) as db, db.begin():
            bind_owner(db, subject, replace=args.action == "replace")
    except AdminError as exc:
        parser.exit(2, f"{exc}. No changes made.\n")
    except SQLAlchemyError:
        parser.exit(
            2, "Database operation failed; no identity details were logged." + chr(10)
        )
    finally:
        engine.dispose()
    print("Owner binding recorded; previous sessions and login flows revoked.")


if __name__ == "__main__":
    main()
