from datetime import datetime, date
from typing import Annotated, Literal, Self
from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, StringConstraints, field_validator, model_validator


# --- User ---
EMAIL_PATTERN = (
    r"^[a-zA-Z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-zA-Z0-9!#$%&'*+/=?^_`{|}~-]+)*"
    r"@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?"
    r"(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$"
)


class UserCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str = Field(max_length=255, pattern=EMAIL_PATTERN)
    password: str
    name: str = Field(max_length=100)
    department: Literal["Dev", "Design", "Sales", "Marketing", "HR", "Finance", "Operations", "Other"]
    position: Literal["employee", "manager"]

    @field_validator("email", "name", mode="before")
    @classmethod
    def trim_registration_fields(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value

    @field_validator("password", "name")
    @classmethod
    def require_nonblank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("This field is required")
        return value


class UserLogin(BaseModel):
    email: str
    password: str

    @field_validator("email", "password")
    @classmethod
    def require_nonblank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("This field is required")
        return value


class Token(BaseModel):
    access_token: str
    token_type: str


class UserOut(BaseModel):
    id: int
    email: str
    name: str
    department: str
    position: Literal["employee", "manager"]

    model_config = {"from_attributes": True}


class UserProfile(UserOut):
    is_super_admin: Literal[True] | None = None


class InviteeOut(BaseModel):
    id: int
    name: str
    department: str
    position: Literal["employee", "manager"]

    model_config = {"from_attributes": True}


# --- Project ---
InviteeId = Annotated[int, Field(strict=True, gt=0, le=2_147_483_647)]


ProjectTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]


PersonalColor = Annotated[str, StringConstraints(pattern=r"^#[0-9A-Fa-f]{6}$", min_length=7, max_length=7)]


class ProjectPreferenceUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    color: PersonalColor | None


class ProjectCreate(BaseModel):
    personal_color: PersonalColor | None = None
    title: ProjectTitle
    description: str | None = None
    start_date: date | None = None
    due_date: date | None = None
    invitee_ids: list[InviteeId] = Field(default_factory=list, max_length=50)

    @model_validator(mode="after")
    def validate_date_range(self) -> Self:
        if self.start_date is not None and self.due_date is not None and self.start_date > self.due_date:
            raise ValueError("Start Date must be on or before End Date.")
        return self


def parse_calendar_date(value: object) -> date:
    if isinstance(value, str):
        try:
            parsed = date.fromisoformat(value)
            if parsed.isoformat() == value:
                return parsed
        except ValueError:
            pass
    raise ValueError("Provide a date in YYYY-MM-DD format.")


CalendarDate = Annotated[date, BeforeValidator(parse_calendar_date)]


class ProjectUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: ProjectTitle | None = None
    description: str | None = None
    start_date: CalendarDate | None = None
    due_date: CalendarDate | None = None
    original_date: CalendarDate | None = None
    is_completed: Literal[True] | None = None
    completion_timezone: str | None = None

    @field_validator("is_completed", mode="before")
    @classmethod
    def require_completion_true(cls, value: object) -> Literal[True]:
        if value is not True:
            raise ValueError("Completion can only be set to true.")
        return True

    @field_validator("start_date", "due_date", "original_date")
    @classmethod
    def require_calendar_date(cls, value: date | None) -> date:
        if value is None:
            raise ValueError("Provide a date in YYYY-MM-DD format.")
        return value

    @model_validator(mode="after")
    def validate_update_fields(self) -> Self:
        fields = self.model_fields_set
        if not fields:
            raise ValueError("Provide at least one project field to update.")
        if "title" in fields and self.title is None:
            raise ValueError("Project name cannot be cleared.")
        if "completion_timezone" in fields:
            if "is_completed" not in fields:
                raise ValueError("Completion timezone is only allowed when completing a project.")
            if self.completion_timezone is None:
                raise ValueError("Provide an IANA timezone or omit completion_timezone.")
        if "is_completed" in fields and fields - {"is_completed", "completion_timezone"}:
            raise ValueError("Complete the project in a separate update.")
        if fields & {"due_date", "original_date"}:
            if fields != {"start_date", "due_date", "original_date"}:
                raise ValueError("Rescheduling requires only the start, end, and original dates.")
            if self.start_date != self.due_date:
                raise ValueError("The start and end dates must match when rescheduling.")
            if self.start_date == self.original_date:
                raise ValueError("Choose a different date when rescheduling.")
        return self


class ProjectOut(BaseModel):
    id: int
    leader_id: int
    title: str
    description: str | None
    start_date: date | None
    due_date: date | None
    is_completed: bool

    model_config = {"from_attributes": True}


class ProjectTeamOut(BaseModel):
    leader: InviteeOut
    members: list[InviteeOut]


DeadlineExtensionMode = Literal["direct", "request", "none"]


class ProjectListItem(ProjectOut):
    personal_color: PersonalColor | None = None
    project_type: Literal["personal", "team"]
    can_manage_invitations: bool
    can_leave_project: bool
    is_owner: bool
    deadline_extension_mode: DeadlineExtensionMode
    can_decide_deadline_requests: bool
    pending_deadline_count: int


# --- Collaboration Request ---
class CollaborationInvite(BaseModel):
    project_id: InviteeId
    invitee_ids: list[InviteeId] = Field(min_length=1, max_length=50)


class CollaborationOut(BaseModel):
    id: int
    project_id: int
    user_id: int
    invited_at: datetime
    status: str
    role: str

    model_config = {"from_attributes": True}


class InvitationResponse(BaseModel):
    status: Literal["accepted", "rejected"]


class ProjectInvitationOut(CollaborationOut):
    invitee: InviteeOut


class PendingInvitationOut(BaseModel):
    id: int
    project_title: str
    invited_at: datetime


# --- Deadline Extension ---
class DeadlineExtensionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    project_id: InviteeId
    requested_due_date: CalendarDate
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class DeadlineExtensionDecision(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["approved", "rejected"]
    expected_due_date: CalendarDate | None = None

    @model_validator(mode="after")
    def validate_expected_deadline(self) -> Self:
        if self.status == "approved" and self.expected_due_date is None:
            raise ValueError("Provide the current deadline when approving a request.")
        if self.status == "rejected" and "expected_due_date" in self.model_fields_set:
            raise ValueError("A rejection does not change the deadline.")
        return self


class DeadlineExtensionOut(BaseModel):
    id: int
    project_id: int
    user_id: int
    status: str
    requested_due_date: date | None
    reason: str | None

    model_config = {"from_attributes": True}


class EmployeeScheduleSummary(BaseModel):
    title: str
    start_date: date
    due_date: date


class EmployeeScheduleExtension(BaseModel):
    requested_due_date: date | None
    status: str
    reason: str | None


class EmployeeScheduleDetail(EmployeeScheduleSummary):
    description: str | None
    deadline_extensions: list[EmployeeScheduleExtension]


EmployeeSchedule = list[EmployeeScheduleDetail | EmployeeScheduleSummary]


# --- Notification ---
class NotificationEvent(BaseModel):
    project_title: str
    sender: str | None = None
    result: str | None = None


class ScheduleChangeEvent(NotificationEvent):
    field: Literal["start_date", "due_date"]
    previous_date: date | None
    new_date: date


class ExtensionRequestEvent(NotificationEvent):
    submission_deadline: date


class NotificationOut(BaseModel):
    id: int
    type: str
    summary: str
    sender: str | None
    project_title: str | None
    created_at: datetime
    is_read: bool


class NotificationPage(BaseModel):
    items: list[NotificationOut]
    next_cursor: str | None


class NotificationRead(BaseModel):
    model_config = ConfigDict(extra="forbid")
    is_read: Literal[True]

    @field_validator("is_read", mode="before")
    @classmethod
    def require_true(cls, value: object) -> object:
        if value is not True:
            raise ValueError("Set is_read to true.")
        return value


class NotificationReadState(BaseModel):
    is_read: bool


class NotificationUnreadCount(BaseModel):
    unread_count: int


class NotificationRequestDetails(BaseModel):
    kind: Literal["invitation", "extension"]
    status: str
    project_title: str | None = None
    description: str | None = None
    start_date: date | None = None
    due_date: date | None = None
    requested_due_date: date | None = None
    extension_days: int | None = None
    historical_period: bool = False
    reason: str | None = None
    request_id: int | None = None
    can_approve: bool = False


class NotificationDetail(NotificationOut):
    request: NotificationRequestDetails | None = None
    schedule: ScheduleChangeEvent | None = None
    result: str | None = None
