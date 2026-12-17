from uuid import UUID

from sqlalchemy.exc import IntegrityError

from .contracts import CVSubmissionDraft
from .cv_contracts import (
    CVCreate,
    CVPatch,
    CVSubmissionHistory,
    CVSubmissionView,
    CVVersionView,
)
from .cv_models import CVLifecycle, CVSubmission, CVSubmissionRequest, CVVersion
from .cv_repository import CVRepository
from .models import Application, utc_now
from .service import CRM, Problem, check_version, not_found


class CVLibrary:
    def __init__(self, crm: CRM) -> None:
        self.crm = crm
        self.repo = CVRepository(crm.repo)

    def version(self, id: UUID, *, lock: bool = False) -> CVVersion:
        found = self.repo.version(id, lock=lock)
        if found is None:
            raise not_found()
        return found

    def create(self, payload: CVCreate) -> CVVersionView:
        if payload.predecessor_id is not None:
            self.version(payload.predecessor_id)
        now = utc_now()
        row = CVVersion(
            owner_id=self.repo.owner_id,
            created_at=now,
            updated_at=now,
            **payload.model_dump(),
        )
        self.repo.session.add(row)
        self.repo.session.flush()
        self.log(row, "cv_created" if payload.predecessor_id is None else "cv_revised")
        return self.view(row)

    def log(self, row: CVVersion, kind: str) -> None:
        self.repo.session.add(
            CVLifecycle(owner_id=self.repo.owner_id, cv_version_id=row.id, type=kind)
        )

    def patch(self, id: UUID, payload: CVPatch, match: str | None) -> CVVersionView:
        row = self.version(id, lock=True)
        check_version(match, row.version)
        changes = {
            key: value
            for key, value in payload.model_dump(exclude_unset=True).items()
            if value != getattr(row, key)
        }
        for key, value in changes.items():
            setattr(row, key, value)
        if changes:
            row.version += 1
            kind = (
                "cv_metadata_updated"
                if "retired" not in changes
                else ("cv_retired" if row.retired else "cv_restored")
            )
            self.log(row, kind)
            self.repo.session.flush()
        return self.view(row)

    def view(self, row: CVVersion) -> CVVersionView:
        return version_view(row, self.repo.counts([row.id]).get(row.id, 0))

    def history(self, id: UUID) -> CVSubmissionHistory:
        snapshot = self.repo.history(id)
        if snapshot is None:
            raise not_found()
        version, rows = snapshot
        return CVSubmissionHistory(
            items=[submission_view(row, retired) for row, retired in rows],
            version=version,
        )

    def reserve(
        self,
        request_id: UUID,
        app: Application,
        row: CVSubmission,
        payload: dict[str, object],
    ) -> None:
        self.repo.session.add(
            CVSubmissionRequest(
                owner_id=self.repo.owner_id,
                id=request_id,
                application_id=app.id,
                submission_id=row.id,
                payload=payload,
            )
        )
        self.flush_request()

    def flush_request(self) -> None:
        try:
            self.repo.session.flush()
        except IntegrityError as exc:
            if getattr(getattr(exc.orig, "diag", None), "constraint_name", None) in {
                "cv_submissions_pkey",
                "cv_submission_requests_pkey",
            }:
                raise Problem(
                    409,
                    "cv_request_conflict",
                    "That submission request has already been used.",
                ) from None
            raise

    def record(
        self,
        app: Application,
        payload: CVSubmissionDraft,
        match: str | None = None,
        *,
        initial: bool = False,
        corrects_id: UUID | None = None,
    ) -> CVSubmissionView:
        if not initial and match is None:
            check_version(match, app.version)
        body = {
            **payload.model_dump(mode="json", exclude={"id", "corrects_id"}),
            "corrects_id": str(corrects_id) if corrects_id else None,
            "initial": initial,
        }
        existing = self.repo.submission_request(payload.id)
        if existing is not None:
            if (
                not initial
                and existing.application_id == app.id
                and existing.payload == body
            ):
                replay = self.repo.submission(existing.submission_id)
                if replay is not None:
                    return submission_view(
                        replay, self.version(replay.cv_version_id).retired
                    )
            raise Problem(
                409,
                "cv_request_conflict",
                "That submission request has already been used.",
            )
        if not initial:
            check_version(match, app.version)
        if app.archived:
            raise Problem(
                409,
                "archived_reference",
                "Restore this application before changing it.",
            )
        prior = self.repo.submission(corrects_id) if corrects_id else None
        if corrects_id and (prior is None or prior.application_id != app.id):
            raise not_found()
        if prior and prior.superseded_at is not None:
            raise Problem(
                409,
                "cv_already_corrected",
                "This submission has already been corrected.",
            )
        selected = self.version(payload.cv_version_id, lock=True)
        duplicate = self.repo.duplicate(app.id, selected.id, payload.submitted_on)
        if duplicate is not None:
            if prior is not None and prior.id != duplicate.id:
                raise Problem(
                    409,
                    "cv_duplicate_submission",
                    "A submission with that version and date already exists.",
                )
            self.reserve(payload.id, app, duplicate, body)
            return submission_view(duplicate, selected.retired)
        same_cv_correction = prior is not None and prior.cv_version_id == selected.id
        if not same_cv_correction:
            check_version(f'"{payload.cv_revision}"', selected.version)
            if selected.retired:
                raise Problem(409, "cv_retired", "Choose an active CV version.")
        source = prior if same_cv_correction and prior is not None else selected
        kind = (
            "cv_version_associated"
            if initial
            else "cv_association_corrected"
            if prior
            else "cv_submission_updated"
            if self.repo.has_submissions(app.id)
            else "cv_submission_recorded"
        )
        now = utc_now()
        if prior:
            prior.superseded_at = max(now, prior.recorded_at)
        row = CVSubmission(
            owner_id=self.repo.owner_id,
            id=payload.id,
            application_id=app.id,
            cv_version_id=selected.id,
            submitted_on=payload.submitted_on,
            recorded_at=now,
            name=source.name,
            label=source.label,
            category=source.category,
            filename=source.filename,
            corrects_id=corrects_id,
        )
        self.repo.session.add(row)
        app.version += 1
        self.crm.event(app, kind, ["cv_submission"])
        self.flush_request()
        self.reserve(payload.id, app, row, body)
        return submission_view(row, selected.retired)


def version_view(row: CVVersion, count: int) -> CVVersionView:
    return CVVersionView.model_validate(row).model_copy(
        update={"application_count": count}
    )


def submission_view(row: CVSubmission, retired: bool) -> CVSubmissionView:
    return CVSubmissionView.model_validate(row, from_attributes=True).model_copy(
        update={"retired": retired}
    )
