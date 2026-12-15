"""Explicit, transactional CRM actions for approved recruitment proposals."""

from uuid import UUID

from sqlalchemy import func, select

from .contracts import ApplicationCreate, Stage, TaskCreate
from .gmail_store import GmailReview
from .models import Application, Company, Task
from .service import CRM, Problem


def prepare_interview(
    crm: CRM, target: Application, expected_version: int | None
) -> UUID:
    if expected_version is None or target.version != expected_version:
        raise Problem(
            412, "stale_version", "Refresh the application before adding the task."
        )
    title = "Prepare for interview"
    existing = crm.session.scalar(
        select(Task.id)
        .where(
            Task.owner_id == crm.repo.owner_id,
            Task.application_id == target.id,
            Task.title == title,
        )
        .limit(1)
    )
    if existing is not None:
        raise Problem(
            409,
            "follow_up_exists",
            "This application already has an interview preparation task.",
        )
    crm.add_task(target, TaskCreate(title=title))
    return target.id


def create_confirmed_application(crm: CRM, row: GmailReview) -> UUID:
    company, title = row.details.get("company"), row.details.get("position")
    if not company or not title:
        raise Problem(
            422,
            "insufficient_evidence",
            "Confirm company and position in the manual application editor.",
        )
    owner = crm.repo.owner_id
    orgs = list(
        crm.session.scalars(
            select(Company.id)
            .where(
                Company.owner_id == owner,
                func.lower(func.btrim(Company.name)) == company.strip().lower(),
            )
            .limit(2)
        )
    )
    if len(orgs) > 1:
        raise Problem(
            409,
            "ambiguous_company",
            "More than one company matches. Select an existing application or use the manual editor.",
        )
    if (
        orgs
        and crm.session.scalar(
            select(Application.id)
            .where(
                Application.owner_id == owner,
                Application.company_id == orgs[0],
                func.lower(func.btrim(Application.role_title)) == title.strip().lower(),
            )
            .limit(1)
        )
        is not None
    ):
        raise Problem(
            409,
            "application_exists",
            "An application for this company and role already exists. Select it instead.",
        )
    payload = ApplicationCreate(
        company_id=orgs[0] if orgs else None,
        company_name=None if orgs else company,
        role_title=title,
        stage=Stage.applied,
    )
    return crm.create_application(payload).id
