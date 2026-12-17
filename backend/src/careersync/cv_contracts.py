from datetime import date, datetime
from typing import Annotated
from uuid import UUID

from pydantic import Field, StrictBool, StringConstraints

from .contracts import CVSubmissionDraft, Input, Name, Output, Title

Filename = Annotated[
    str, StringConstraints(max_length=255, pattern=r"^[^\x00-\x1f\x7f]*$")
]
Notes = Annotated[str, StringConstraints(max_length=4000, pattern=r"^[^\x00]*$")]


class CVMetadata(Input):
    name: Name
    label: Title
    category: Title
    filename: Filename = ""
    notes: Notes = ""


class CVCreate(CVMetadata):
    predecessor_id: UUID | None = None


class CVPatch(Input):
    name: Name = Field(default_factory=lambda: "unused")
    label: Title = Field(default_factory=lambda: "unused")
    category: Title = Field(default_factory=lambda: "unused")
    filename: Filename = ""
    notes: Notes = ""
    retired: StrictBool = False


class CVVersionView(Output):
    id: UUID
    name: str
    label: str
    category: str
    filename: str
    notes: str
    predecessor_id: UUID | None
    retired: bool
    version: int
    created_at: datetime
    updated_at: datetime
    application_count: int = 0


class CVVersionPage(Output):
    items: list[CVVersionView]
    next_cursor: UUID | None


class CVSubmissionWrite(CVSubmissionDraft):
    corrects_id: UUID | None = None


class CVSubmissionView(Output):
    id: UUID
    cv_version_id: UUID
    submitted_on: date
    recorded_at: datetime
    name: str
    label: str
    category: str
    filename: str
    superseded_at: datetime | None
    corrects_id: UUID | None
    retired: bool = False


class CVSubmissionHistory(Output):
    items: list[CVSubmissionView]
    version: int


class CVApplicationView(Output):
    id: UUID
    role: str
    company: str
    archived: bool


class CVApplicationPage(Output):
    items: list[CVApplicationView]
    next_cursor: UUID | None


class CVLifecycleView(Output):
    type: str
    occurred_at: datetime


class CVLifecyclePage(Output):
    items: list[CVLifecycleView]
