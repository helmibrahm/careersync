from typing import Annotated, Literal, Self
from urllib.parse import urlsplit
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import (
    Field,
    StrictBool,
    StringConstraints,
    field_validator,
    model_validator,
)

from .contracts import DeadlineDate, DeadlineTime, Input, Title

Long = Annotated[str, StringConstraints(max_length=20000, pattern=r"^[^\x00]*$")]
Note = Annotated[str, StringConstraints(max_length=4000, pattern=r"^[^\x00]*$")]
Short = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, max_length=240, pattern=r"^[^\x00-\x1f\x7f]*$"
    ),
]


class JobDescription(Input):
    body: Long
    captured_on: DeadlineDate
    url: Annotated[str, StringConstraints(max_length=2048)] = ""
    responsibilities: Note = ""
    requirements: Note = ""
    preferred: Note = ""
    salary_details: Short = ""
    employment_type: Short = ""
    arrangement: Short = ""

    @field_validator("body")
    @classmethod
    def has_text(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Enter the original job description")
        return value

    @field_validator("url")
    @classmethod
    def source_url(cls, value: str) -> str:
        if not value:
            return value
        if (
            any(c.isspace() or ord(c) < 32 for c in value)
            or "\\" in value
            or "\x7f" in value
        ):
            raise ValueError("Use an HTTP or HTTPS posting URL")
        parsed = urlsplit(value)
        if (
            parsed.scheme not in {"https", "http"}
            or not parsed.hostname
            or parsed.username is not None
            or parsed.password is not None
        ):
            raise ValueError("Use an HTTP or HTTPS posting URL without credentials")
        _ = parsed.port
        return value


class ChecklistItem(Input):
    title: Title
    done: StrictBool = False


class Preparation(Input):
    checklist: list[ChecklistItem] = Field(default_factory=list, max_length=50)
    notes: Note = ""
    technical_qa: Note = ""
    interviewer_questions: Note = ""
    company_research: Note = ""


RoundStatus = Literal["planned", "scheduled", "completed", "rescheduled", "cancelled"]


class RoundDraft(Input):
    title: Title
    status: RoundStatus = "planned"
    due_at: DeadlineTime | None = None
    timezone: Annotated[str, StringConstraints(max_length=80)] = "Asia/Kuala_Lumpur"
    interview_type: Literal["hr", "technical", "panel", "case", "other"] = "other"
    location: Note = ""
    interviewer_notes: Note = ""
    feedback: Note = ""
    follow_up: Note = ""

    @field_validator("timezone")
    @classmethod
    def valid_zone(cls, value: str) -> str:
        if (
            not value.isascii()
            or "\\" in value
            or any(part in {"", ".", ".."} for part in value.split("/"))
        ):
            raise ValueError("Choose an IANA timezone")
        try:
            ZoneInfo(value)
        except ValueError, ZoneInfoNotFoundError:
            raise ValueError("Choose an IANA timezone") from None
        return value

    @model_validator(mode="after")
    def schedule_state(self) -> Self:
        if self.status == "planned" and self.due_at is not None:
            raise ValueError("Use Scheduled when assigning a time")
        if (
            self.status in {"scheduled", "rescheduled", "completed"}
            and self.due_at is None
        ):
            raise ValueError("This status requires a scheduled time")
        return self


class RoundView(RoundDraft):
    id: UUID
    version: int


class HubView(Input):
    version: int
    description: JobDescription | None
    preparation: Preparation
    rounds: list[RoundView]
