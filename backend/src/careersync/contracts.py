import re
from datetime import UTC, date, datetime
from enum import StrEnum
from typing import Annotated, Self
from uuid import UUID

from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StrictBool,
    StringConstraints,
    model_validator,
)


class Stage(StrEnum):
    interested = "interested"
    applied = "applied"
    screening = "screening"
    interviewing = "interviewing"
    assessment = "assessment"
    offered = "offered"
    accepted = "accepted"
    rejected = "rejected"
    withdrawn = "withdrawn"


class TaskCategory(StrEnum):
    general = "general"
    recruiter_follow_up = "recruiter_follow_up"
    interview_preparation = "interview_preparation"
    interview = "interview"
    assessment = "assessment"
    document_submission = "document_submission"
    application_deadline = "application_deadline"


class Priority(StrEnum):
    high = "high"
    normal = "normal"
    low = "low"


Name = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=1,
        max_length=160,
        pattern=r"^[^\x00-\x1f\x7f]+$",
    ),
]
Title = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=1,
        max_length=120,
        pattern=r"^[^\x00-\x1f\x7f]+$",
    ),
]
Location = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, max_length=160, pattern=r"^[^\x00-\x1f\x7f]*$"
    ),
]
Salary = Annotated[int, Field(strict=True, ge=1, le=99999999)]


def date_only(value: object) -> object:
    if not isinstance(value, str) or not re.fullmatch(
        r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value
    ):
        raise ValueError("Use a YYYY-MM-DD date")
    return value


def timed_text(value: object) -> object:
    if not isinstance(value, str) or not re.match(
        r"[0-9]{4}-[0-9]{2}-[0-9]{2}T", value
    ):
        raise ValueError("Use an RFC 3339 timestamp")
    return value


def bounded_timestamp(value: datetime) -> datetime:
    if not 1900 <= value.year <= 2199:
        raise ValueError("Deadline years must be 1900 through 2199")
    return value.astimezone(UTC)


DeadlineDate = Annotated[
    date, BeforeValidator(date_only), Field(ge=date(1900, 1, 1), le=date(2199, 12, 31))
]
DeadlineTime = Annotated[
    AwareDatetime, BeforeValidator(timed_text), AfterValidator(bounded_timestamp)
]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class CompanyCreate(Input):
    name: Name


class TaskCreate(Input):
    title: Title
    category: TaskCategory = TaskCategory.general
    priority: Priority = Priority.normal
    due_date: DeadlineDate | None = None
    due_at: DeadlineTime | None = None

    @model_validator(mode="after")
    def single_deadline(self) -> Self:
        if self.due_date is not None and self.due_at is not None:
            raise ValueError("Specify one deadline")
        if self.category == TaskCategory.interview and self.due_at is None:
            raise ValueError("An interview needs a date and time")
        return self


class TaskPatch(Input):
    title: Title = Field(default_factory=lambda: "unused")
    category: TaskCategory = TaskCategory.general
    priority: Priority = Priority.normal
    due_date: DeadlineDate | None = None
    due_at: DeadlineTime | None = None
    completed: StrictBool = False


class CVSubmissionDraft(Input):
    id: UUID
    cv_version_id: UUID
    cv_revision: Annotated[int, Field(strict=True, ge=1)]
    submitted_on: DeadlineDate


class ApplicationCreate(Input):
    company_id: UUID | None = None
    company_name: Name | None = None
    role_title: Name
    stage: Stage = Stage.interested
    location: Location = ""
    salary: Salary | None = None
    initial_task: TaskCreate | None = None
    initial_cv: CVSubmissionDraft | None = None

    @model_validator(mode="after")
    def single_company(self) -> Self:
        if (self.company_id is None) == (self.company_name is None):
            raise ValueError("Specify one company")
        return self


class ApplicationPatch(Input):
    company_id: UUID | None = None
    company_name: Name | None = None
    role_title: Name = Field(default_factory=lambda: "unused")
    stage: Stage = Stage.interested
    location: Location = ""
    salary: Salary | None = None
    on_hold: StrictBool = False
    archived: StrictBool = False


class Output(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Entity(Output):
    id: UUID
    created_at: datetime
    updated_at: datetime


class CompanyView(Entity):
    name: str


class TaskView(Entity):
    application_id: UUID
    title: str
    category: TaskCategory
    round_status: str | None = None
    priority: Priority
    due_date: date | None
    due_at: datetime | None
    completed_at: datetime | None
    version: int


class InterviewSchedule(BaseModel):
    round_id: UUID
    before: AwareDatetime | None
    after: AwareDatetime | None


class EventView(Output):
    id: UUID
    occurred_at: datetime
    type: str
    changed_fields: list[str]
    interview_schedule: InterviewSchedule | None = None
    stage_before: Stage | None
    stage_after: Stage | None


class ApplicationView(Entity):
    company: CompanyView
    role_title: str
    stage: Stage
    location: str
    salary: int | None
    on_hold: bool
    archived: bool
    version: int
    tasks: list[TaskView]
    next_action: TaskView | None = None


class ApplicationPage(Output):
    items: list[ApplicationView]
    next_cursor: UUID | None


class HistoryPage(Output):
    items: list[EventView]
    next_cursor: UUID | None


class TodayView(Output):
    date: date
    time_zone: str
    overdue: list[TaskView]
    today: list[TaskView]
    tomorrow: list[TaskView]
    upcoming: list[TaskView]
    undated: list[TaskView]
