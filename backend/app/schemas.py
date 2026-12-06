from datetime import datetime, date
from typing import Annotated, Literal, Self
from pydantic import BaseModel, Field, field_validator, model_validator


# --- User ---
EMAIL_PATTERN = (
    r"^[a-zA-Z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-zA-Z0-9!#$%&'*+/=?^_`{|}~-]+)*"
    r"@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?"
    r"(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$"
)


class UserCreate(BaseModel):
    email: str = Field(max_length=255, pattern=EMAIL_PATTERN)
    password: str
    name: str = Field(max_length=100)
    department: str = Field(max_length=100)
    position: Literal["employee", "manager"]

    @field_validator("email", "name", "department", mode="before")
    @classmethod
    def trim_registration_fields(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value

    @field_validator("password", "name", "department")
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


class InviteeOut(BaseModel):
    id: int
    name: str
    department: str
    position: Literal["employee", "manager"]

    model_config = {"from_attributes": True}


# --- Project ---
InviteeId = Annotated[int, Field(strict=True, gt=0, le=2_147_483_647)]


class ProjectCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str | None = None
    start_date: date | None = None
    due_date: date | None = None
    invitee_ids: list[InviteeId] = Field(default_factory=list, max_length=50)

    @field_validator("title", mode="before")
    @classmethod
    def trim_title(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value

    @model_validator(mode="after")
    def validate_date_range(self) -> Self:
        if self.start_date is not None and self.due_date is not None and self.start_date > self.due_date:
            raise ValueError("Start Date must be on or before End Date.")
        return self


class ProjectUpdate(BaseModel):
    title: str | None = None
    description: str | None = None
    start_date: date | None = None
    due_date: date | None = None


class ProjectOut(BaseModel):
    id: int
    leader_id: int
    title: str
    description: str | None
    start_date: date | None
    due_date: date | None
    is_completed: bool

    model_config = {"from_attributes": True}


class ProjectListItem(ProjectOut):
    project_type: Literal["personal", "team"]
    can_manage_invitations: bool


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
    project_id: int
    requested_due_date: date | None = None
    reason: str | None = None


class DeadlineExtensionStatusUpdate(BaseModel):
    status: str


class DeadlineExtensionOut(BaseModel):
    id: int
    project_id: int
    user_id: int
    status: str
    requested_due_date: date | None
    reason: str | None

    model_config = {"from_attributes": True}


# --- Notification ---
class NotificationOut(BaseModel):
    id: int
    user_id: int
    project_id: int | None
    is_read: bool
    type: str
    created_at: datetime
    info: str

    model_config = {"from_attributes": True}
