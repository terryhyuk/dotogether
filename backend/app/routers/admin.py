from datetime import date, timedelta
from hashlib import sha256
import json
from threading import Lock
from time import monotonic
from typing import Annotated

from anyio import from_thread
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field, SecretStr, model_validator
from sqlalchemy import delete, or_, select, text
from sqlalchemy.exc import OperationalError, SQLAlchemyError
from sqlalchemy.orm import Session

from app import models, schemas
from app.database import get_db
from app.routers.auth import get_current_user
from app.utils.notifications import add_notification, publish_notifications
from app.utils.project_events import publish_invitations_changed, publish_projects_changed
from app.utils.security import create_access_token, decode_access_token, verify_password

router = APIRouter(prefix="/admin", tags=["Super Admin"])
Database = Annotated[Session, Depends(get_db)]
MAX_SELECTION = 50


def require_super_admin(user: Annotated[models.User, Depends(get_current_user)]) -> models.User:
    if not user.is_super_admin:
        raise HTTPException(403, "Super Admin access required.")
    return user


Admin = Annotated[models.User, Depends(require_super_admin)]


class AdminUser(schemas.UserOut):
    is_super_admin: bool


class AdminProject(schemas.ProjectOut):
    project_type: str


AdminCalendarPerson = schemas.InviteeOut


class AdminCalendarProject(schemas.ProjectOut):
    project_type: str
    owner: AdminCalendarPerson
    participants: list[AdminCalendarPerson]


class DeletionSelection(BaseModel):
    model_config = ConfigDict(extra="forbid")

    user_ids: list[schemas.InviteeId] = Field(default_factory=list, max_length=MAX_SELECTION)
    project_ids: list[schemas.InviteeId] = Field(default_factory=list, max_length=MAX_SELECTION)

    @model_validator(mode="after")
    def validate_selection(self):
        if not 1 <= len(self.user_ids) + len(self.project_ids) <= MAX_SELECTION:
            raise ValueError("Select between 1 and 50 records.")
        if len(set(self.user_ids)) != len(self.user_ids) or len(set(self.project_ids)) != len(self.project_ids):
            raise ValueError("Each record may be selected only once.")
        return self


class DeletionConfirmation(DeletionSelection):
    confirmation: str = Field(min_length=1, max_length=1000)
    password: SecretStr = Field(min_length=1, max_length=1024)


@router.get("/users")
def list_users(
    db: Database, _admin: Admin, response: Response,
    after: Annotated[int, Query(ge=0, le=2_147_483_647)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
):
    response.headers["Cache-Control"] = "no-store"
    rows = db.scalars(select(models.User).where(models.User.id > after).order_by(models.User.id).limit(limit + 1)).all()
    return {
        "items": [AdminUser.model_validate(row) for row in rows[:limit]],
        "next_after": rows[limit - 1].id if len(rows) > limit else None,
    }


@router.get("/projects")
def list_projects(
    db: Database, _admin: Admin, response: Response,
    after: Annotated[int, Query(ge=0, le=2_147_483_647)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
):
    response.headers["Cache-Control"] = "no-store"
    project = models.Project
    team = select(models.CollaborationRequest.id).where(models.CollaborationRequest.project_id == project.id).exists()
    rows = db.execute(
        select(project, team).where(project.id > after).order_by(project.id).limit(limit + 1)
    ).all()
    return {
        "items": [
            AdminProject(**schemas.ProjectOut.model_validate(row).model_dump(), project_type="team" if is_team else "personal")
            for row, is_team in rows[:limit]
        ],
        "next_after": rows[limit - 1][0].id if len(rows) > limit else None,
    }


@router.get("/calendars")
def list_all_calendar_projects(
    db: Database, _admin: Admin, response: Response,
    user_id: Annotated[int | None, Query(gt=0, le=2_147_483_647)] = None,
    project_id: Annotated[int | None, Query(gt=0, le=2_147_483_647)] = None,
    start_date: date | None = None,
    end_date: date | None = None,
    after: Annotated[int, Query(ge=0, le=2_147_483_647)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 100,
):
    response.headers["Cache-Control"] = "no-store"
    if start_date is not None and end_date is not None and start_date > end_date:
        raise HTTPException(422, "Start date must be on or before end date.")

    project = models.Project
    membership = models.CollaborationRequest
    is_team = select(membership.id).where(membership.project_id == project.id).exists()
    query = select(project, is_team, models.User).join(models.User, models.User.id == project.leader_id)
    if project_id is not None:
        query = query.where(project.id == project_id)
    if user_id is not None:
        participates = select(membership.id).where(
            membership.project_id == project.id,
            membership.user_id == user_id,
            membership.status == "accepted",
        ).exists()
        query = query.where(or_(project.leader_id == user_id, participates))
    if start_date is not None:
        query = query.where(project.due_date >= start_date)
    if end_date is not None:
        query = query.where(project.start_date <= end_date)
    rows = db.execute(query.where(project.id > after).order_by(project.id).limit(limit + 1)).all()
    page = rows[:limit]
    project_ids = [row[0].id for row in page]
    accepted = db.execute(
        select(membership.project_id, models.User)
        .join(models.User, models.User.id == membership.user_id)
        .where(membership.project_id.in_(project_ids), membership.status == "accepted")
        .order_by(membership.project_id, models.User.id)
    ).all() if project_ids else []
    participants: dict[int, list[AdminCalendarPerson]] = {}
    for related_project_id, user in accepted:
        participants.setdefault(related_project_id, []).append(AdminCalendarPerson.model_validate(user))

    return {
        "items": [
            AdminCalendarProject(
                **schemas.ProjectOut.model_validate(row[0]).model_dump(),
                project_type="team" if row[1] else "personal",
                owner=AdminCalendarPerson.model_validate(row[2]),
                participants=participants.get(row[0].id, []),
            )
            for row in page
        ],
        "next_after": page[-1][0].id if len(rows) > limit else None,
    }


def deletion_impact(db: Session, selection: DeletionSelection) -> dict:
    user_ids, project_ids = selection.user_ids, selection.project_ids
    users = db.scalars(select(models.User).where(models.User.id.in_(user_ids)).order_by(models.User.id)).all()
    if any(user.is_super_admin for user in users):
        raise HTTPException(409, "The Super Admin account cannot be deleted.")
    projects = db.scalars(select(models.Project).where(models.Project.id.in_(project_ids)).order_by(models.Project.id)).all()
    if len(users) != len(user_ids) or len(projects) != len(project_ids):
        raise HTTPException(404, "One or more selected records no longer exist.")
    owned = db.scalars(
        select(models.Project.id).where(models.Project.leader_id.in_(user_ids)).order_by(models.Project.id)
    ).all()
    if set(owned) - set(project_ids):
        raise HTTPException(409, "Select all projects owned by the selected users before deleting them.")

    membership = models.CollaborationRequest
    extension = models.DeadlineExtension
    preference = models.ProjectPreference
    notice = models.Notification
    memberships = db.execute(
        select(membership.id, membership.project_id, membership.user_id, membership.status)
        .where(or_(membership.project_id.in_(project_ids), membership.user_id.in_(user_ids)))
        .order_by(membership.id)
    ).all()
    extensions = db.execute(
        select(extension.id, extension.project_id, extension.user_id, extension.status)
        .where(or_(extension.project_id.in_(project_ids), extension.user_id.in_(user_ids)))
        .order_by(extension.id)
    ).all()
    preferences = db.execute(
        select(preference.project_id, preference.user_id)
        .where(or_(preference.project_id.in_(project_ids), preference.user_id.in_(user_ids)))
        .order_by(preference.project_id, preference.user_id)
    ).all()
    notifications = db.execute(
        select(notice.id, notice.user_id, notice.project_id, notice.collaboration_request_id, notice.deadline_extension_id)
        .where(or_(
            notice.user_id.in_(user_ids), notice.project_id.in_(project_ids),
            notice.collaboration_request_id.in_([row.id for row in memberships]),
            notice.deadline_extension_id.in_([row.id for row in extensions]),
        )).order_by(notice.id)
    ).all()
    affected_projects = set(project_ids) | {row.project_id for row in memberships} | {row.project_id for row in extensions}
    surviving_projects = sorted(affected_projects - set(project_ids))
    return {
        "users": [schemas.UserOut.model_validate(user).model_dump() for user in users],
        "projects": [schemas.ProjectOut.model_validate(project).model_dump(mode="json") for project in projects],
        "memberships": [dict(row._mapping) for row in memberships],
        "extensions": [dict(row._mapping) for row in extensions],
        "preferences": [dict(row._mapping) for row in preferences],
        "notifications": [dict(row._mapping) for row in notifications],
        "surviving_project_ids": surviving_projects,
    }


def digest(impact: dict) -> str:
    return sha256(json.dumps(impact, sort_keys=True).encode()).hexdigest()


@router.post("/deletion-preview")
def preview_deletion(selection: DeletionSelection, db: Database, admin: Admin, response: Response):
    response.headers["Cache-Control"] = "no-store"
    impact = deletion_impact(db, selection)
    # The non-numeric subject cannot be used as a login bearer token.
    confirmation = create_access_token(
        {"sub": f"admin-delete:{admin.id}", "impact": digest(impact)}, expires_delta=timedelta(minutes=5),
    )
    return {
        "confirmation": confirmation, "users": impact["users"], "projects": impact["projects"],
        "counts": {key: len(rows) for key, rows in impact.items()}, "surviving_project_ids": impact["surviving_project_ids"],
    }


_password_lock = Lock()
_password_failures = 0
_password_window = 0.0


def confirm_password(admin: models.User, password: SecretStr) -> None:
    global _password_failures, _password_window
    # There is one privileged account and one supported API worker.
    with _password_lock:
        now = monotonic()
        if now >= _password_window:
            _password_failures = 0
            _password_window = now + 60
        if _password_failures >= 5:
            raise HTTPException(429, "Too many failed confirmations. Try again in a minute.")
        if not verify_password(password.get_secret_value(), admin.password_hash):
            _password_failures += 1
            raise HTTPException(403, "Password confirmation failed.")
        _password_failures = 0


@router.post("/deletions")
def confirm_deletion(selection: DeletionConfirmation, db: Database, admin: Admin):
    token = decode_access_token(selection.confirmation)
    if token is None or token.get("sub") != f"admin-delete:{admin.id}":
        raise HTTPException(409, "Deletion preview expired or invalid. Review the selection again.")
    confirm_password(admin, selection.password)
    confirmed_password_hash = admin.password_hash
    # Prevent a new dependency from appearing between confirmation and cascading deletes.
    # Fail immediately if another transaction is writing; readers can continue.
    try:
        db.execute(text(
            "LOCK TABLE users, projects, collaboration_requests, deadline_extensions, "
            "project_preferences, notifications IN SHARE ROW EXCLUSIVE MODE NOWAIT"
        ))
    except OperationalError as error:
        if getattr(error.orig, "pgcode", None) != "55P03":
            raise
        db.rollback()
        raise HTTPException(409, "Records are busy. Review the selection again.") from None
    admin = db.get(models.User, admin.id, populate_existing=True)
    if admin is None:
        raise HTTPException(403, "Super Admin access required.")
    require_super_admin(admin)
    if admin.password_hash != confirmed_password_hash:
        raise HTTPException(409, "Credentials changed. Review the selection again.")
    impact = deletion_impact(db, selection)
    if token.get("impact") != digest(impact):
        raise HTTPException(409, "Deletion impact changed. Review the selection again.")

    deleted_users = set(selection.user_ids)
    deleted_projects = set(selection.project_ids)
    recipients = deleted_users | {row["leader_id"] for row in impact["projects"]}
    recipients.update(row["user_id"] for row in impact["memberships"])
    # Remaining collaborators and owners must refresh when a member or requester disappears.
    remaining = impact["surviving_project_ids"]
    recipients.update(db.scalars(select(models.Project.leader_id).where(models.Project.id.in_(remaining))))
    recipients.update(db.scalars(select(models.CollaborationRequest.user_id).where(
        models.CollaborationRequest.project_id.in_(remaining),
        models.CollaborationRequest.status.in_(("accepted", "pending")),
    )))
    notice_recipients = {row["user_id"] for row in impact["notifications"]} - deleted_users
    for project in impact["projects"]:
        audience = {row["user_id"] for row in impact["memberships"] if
                    row["project_id"] == project["id"] and row["status"] == "accepted"}
        audience -= deleted_users | {project["leader_id"]}
        snapshot = schemas.NotificationEvent(project_title=project["title"], sender=admin.name, result="deleted")
        for user_id in audience:
            add_notification(db, db.get(models.Project, project["id"]), user_id, "project_deleted",
                             f'The project "{project["title"]}" was deleted.', snapshot)
        notice_recipients.update(audience)

    counts = {key: len(rows) for key, rows in impact.items()}
    try:
        db.flush()
        db.execute(delete(models.Project).where(models.Project.id.in_(deleted_projects)))
        db.execute(delete(models.User).where(models.User.id.in_(deleted_users)))
        db.add(models.AdminDeletionAudit(actor_user_id=admin.id, impact={
            "user_ids": sorted(deleted_users), "project_ids": sorted(deleted_projects),
            "membership_ids": [row["id"] for row in impact["memberships"]],
            "extension_ids": [row["id"] for row in impact["extensions"]],
            "notification_ids": [row["id"] for row in impact["notifications"]],
            "surviving_project_ids": remaining, "counts": counts,
        }))
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(500, "Deletion could not be confirmed. Refresh the records before trying again.") from None
    from_thread.run_sync(publish_projects_changed, recipients)
    from_thread.run_sync(publish_invitations_changed, recipients)
    publish_notifications(notice_recipients)
    return {"deleted_users": len(deleted_users), "deleted_projects": len(deleted_projects)}
