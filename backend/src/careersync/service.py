from datetime import UTC, datetime, time, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo

from .contracts import (
    ApplicationCreate,
    ApplicationPatch,
    ApplicationView,
    EventView,
    TaskCategory,
    TaskCreate,
    TaskPatch,
    TaskView,
    TodayView,
)
from .models import Application, ApplicationEvent, Company, Task, utc_now
from .repository import CRMRepository


class Problem(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        self.status, self.code, self.message = status, code, message
        super().__init__(code)


def not_found() -> Problem:
    return Problem(404, "not_found", "Record not found.")


def check_version(header: str | None, version: int) -> None:
    if header is None:
        raise Problem(
            428, "precondition_required", "Send the current If-Match version."
        )
    if header != f'"{version}"':
        raise Problem(
            412,
            "stale_version",
            "This record changed. Review the latest version before retrying.",
        )


def deadline(task: Task, zone: ZoneInfo) -> datetime | None:
    if task.due_at is not None:
        return task.due_at.astimezone(UTC)
    if task.due_date is not None:
        return datetime.combine(task.due_date, time.max, zone).astimezone(UTC)
    return None


def order_tasks(tasks: list[Task], zone: ZoneInfo) -> list[Task]:
    priorities = {"high": 0, "normal": 1, "low": 2}
    return sorted(
        tasks,
        key=lambda task: (
            priorities[task.priority],
            deadline(task, zone) or datetime.max.replace(tzinfo=UTC),
            task.id,
        ),
    )


class CRM:
    def __init__(self, repository: CRMRepository, zone: ZoneInfo) -> None:
        self.repo, self.zone = repository, zone
        self.session = repository.session

    def company(self, id: UUID) -> Company:
        found = self.repo.company(id)
        if found is None:
            raise not_found()
        return found

    def create_company(self, name: str) -> Company:
        company = Company(owner_id=self.repo.owner_id, name=name)
        self.session.add(company)
        self.session.flush()
        return company

    def application(self, id: UUID, *, lock: bool = False) -> Application:
        found = self.repo.application(id, lock=lock)
        if found is None:
            raise not_found()
        return found

    def event(
        self,
        app: Application,
        kind: str,
        fields: list[str],
        before: str | None = None,
        after: str | None = None,
    ) -> None:
        self.session.add(
            ApplicationEvent(
                owner_id=self.repo.owner_id,
                application_id=app.id,
                type=kind,
                changed_fields=fields,
                stage_before=before,
                stage_after=after,
            )
        )

    def create_application(self, payload: ApplicationCreate) -> Application:
        company = (
            self.company(payload.company_id)
            if payload.company_id is not None
            else self.create_company(str(payload.company_name))
        )
        app = Application(
            owner_id=self.repo.owner_id,
            company=company,
            **payload.model_dump(
                exclude={"company_id", "company_name", "initial_task"}
            ),
        )
        self.session.add(app)
        self.session.flush()
        self.event(app, "application_created", [], after=app.stage)
        if payload.initial_task:
            self.add_task(app, payload.initial_task)
        return app

    def patch_application(
        self, id: UUID, payload: ApplicationPatch, match: str | None
    ) -> Application:
        app = self.application(id, lock=True)
        check_version(match, app.version)
        changes = payload.model_dump(exclude_unset=True)
        if app.archived and changes != {"archived": False}:
            raise Problem(
                409,
                "archived_reference",
                "Restore this application before changing it.",
            )
        if "company_id" in changes or "company_name" in changes:
            if (payload.company_id is None) == (payload.company_name is None):
                raise Problem(422, "invalid_field", "Specify one company.")
            changes.pop("company_id", None)
            changes.pop("company_name", None)
            if payload.company_id is not None and payload.company_id != app.company_id:
                app.company = self.company(payload.company_id)
                self.event(app, "application_updated", ["company_id"])
                app.version += 1
            elif (
                payload.company_name is not None
                and payload.company_name != app.company.name
            ):
                app.company = self.create_company(payload.company_name)
                self.event(app, "application_updated", ["company_id"])
                app.version += 1
        before = app.stage
        effective = [
            key for key, value in changes.items() if getattr(app, key) != value
        ]
        for key in effective:
            setattr(app, key, changes[key])
        if effective:
            app.version += 1
            for field, kind in (
                ("stage", "stage_changed"),
                (
                    "on_hold",
                    "application_held" if app.on_hold else "application_resumed",
                ),
                (
                    "archived",
                    "application_archived" if app.archived else "application_restored",
                ),
            ):
                if field in effective:
                    self.event(
                        app,
                        kind,
                        [field],
                        before if field == "stage" else None,
                        app.stage if field == "stage" else None,
                    )
                    effective.remove(field)
            if effective:
                self.event(app, "application_updated", effective)
        self.session.flush()
        return app

    def add_task(self, app: Application, payload: TaskCreate) -> Task:
        if app.archived:
            raise Problem(
                409,
                "archived_reference",
                "Restore this application before changing its tasks.",
            )
        task = Task(owner_id=self.repo.owner_id, **payload.model_dump())
        app.tasks.append(task)
        app.version += 1
        self.event(app, "task_created", [])
        self.session.flush()
        return task

    def task(self, application_id: UUID, task_id: UUID) -> Task:
        found = self.repo.task(application_id, task_id)
        if found is None:
            raise not_found()
        return found

    def patch_task(
        self, application_id: UUID, task_id: UUID, payload: TaskPatch, match: str | None
    ) -> Task:
        app = self.application(application_id, lock=True)
        task = self.task(application_id, task_id)
        check_version(match, task.version)
        if app.archived:
            raise Problem(
                409,
                "archived_reference",
                "Restore this application before changing its tasks.",
            )
        changes = payload.model_dump(exclude_unset=True)
        if (
            changes.get("due_date", task.due_date) is not None
            and changes.get("due_at", task.due_at) is not None
        ):
            raise Problem(422, "invalid_field", "Specify one deadline.")
        if (
            changes.get("category", task.category) == TaskCategory.interview
            and changes.get("due_at", task.due_at) is None
        ):
            raise Problem(422, "invalid_field", "An interview needs a date and time.")
        completed = changes.pop("completed", task.completed_at is not None)
        effective = [
            key for key, value in changes.items() if getattr(task, key) != value
        ]
        for key in effective:
            setattr(task, key, changes[key])
        toggled = completed != (task.completed_at is not None)
        if toggled:
            task.completed_at = utc_now() if completed else None
            self.event(
                app,
                "task_completed" if completed else "task_reopened",
                ["completed_at"],
            )
        if effective:
            self.event(app, "task_updated", effective)
        if toggled or effective:
            task.version += 1
            app.version += 1
        self.session.flush()
        return task

    def next_action(self, app: Application) -> TaskView | None:
        eligible = order_tasks(
            [task for task in app.tasks if task.completed_at is None], self.zone
        )
        return TaskView.model_validate(eligible[0]) if eligible else None

    def view(self, app: Application) -> ApplicationView:
        view = ApplicationView.model_validate(app)
        view.next_action = self.next_action(app)
        return view

    def history(
        self, id: UUID, cursor: UUID | None, limit: int
    ) -> tuple[list[EventView], UUID | None]:
        self.application(id)
        rows = self.repo.history(id, cursor, limit)
        if rows is None:
            raise Problem(400, "invalid_cursor", "Invalid history cursor.")
        return [EventView.model_validate(row) for row in rows[:limit]], rows[
            limit - 1
        ].id if len(rows) > limit else None

    def today(self) -> TodayView:
        now = utc_now()
        local_date = now.astimezone(self.zone).date()
        view = TodayView(
            date=local_date,
            time_zone=self.zone.key,
            overdue=[],
            today=[],
            tomorrow=[],
            upcoming=[],
            undated=[],
        )
        for task in order_tasks(self.repo.worklist(), self.zone):
            due = deadline(task, self.zone)
            if due is None:
                view.undated.append(TaskView.model_validate(task))
                continue
            day = due.astimezone(self.zone).date()
            bucket = (
                view.overdue
                if day < local_date or (task.due_at is not None and due < now)
                else view.today
                if day == local_date
                else view.tomorrow
                if day == local_date + timedelta(days=1)
                else view.upcoming
            )
            bucket.append(TaskView.model_validate(task))
        return view
