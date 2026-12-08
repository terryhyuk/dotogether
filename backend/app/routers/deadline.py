from datetime import date

from anyio import from_thread
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app import models, schemas
from app.database import get_db
from app.routers.auth import get_current_user
from app.routers.projects import project_recipients
from app.utils.deadlines import deadline_permissions
from app.utils.invitations import has_invitation_history
from app.utils.notifications import (
    add_notification, add_schedule_notifications, changed_notice_recipients,
    mark_request_notice_read, project_notice_views, publish_notifications,
)
from app.utils.project_events import publish_projects_changed

router = APIRouter(prefix="/deadline-extensions", tags=["Deadline Extensions"])


@router.get("/project/{project_id}", response_model=list[schemas.DeadlineExtensionOut])
def get_project_deadline_extensions(
    project_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    accepted = db.query(models.CollaborationRequest.id).filter_by(
        project_id=project_id, user_id=current_user.id, status="accepted",
    ).exists()
    rows = db.query(models.Project.id, models.DeadlineExtension).outerjoin(
        models.DeadlineExtension,
    ).filter(
        models.Project.id == project_id,
        or_(models.Project.leader_id == current_user.id, accepted),
    ).order_by(models.DeadlineExtension.id).all()
    if not rows:
        raise HTTPException(status_code=404, detail="Project not found.")

    return [extension for _, extension in rows if extension is not None]


def lock_project(db: Session, project_id: int) -> models.Project:
    project = db.query(models.Project).filter_by(id=project_id).with_for_update().first()
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    return project


def validate_deadline(project: models.Project, requested_date: date) -> None:
    if project.due_date is None:
        raise HTTPException(status_code=409, detail="The project has no deadline to extend.")
    if requested_date <= project.due_date:
        raise HTTPException(status_code=422, detail="The requested date must be later than the current deadline.")
    if project.start_date is not None and requested_date < project.start_date:
        raise HTTPException(status_code=422, detail="The requested date cannot be before the start date.")


def apply_extension(
    db: Session, project: models.Project, requested_date: date, notify: set[int], actor: models.User,
) -> None:
    previous = project.due_date
    project.due_date = requested_date
    # Flush any just-approved request before looking for remaining pending requests.
    db.flush()
    db.query(models.DeadlineExtension).filter(
        models.DeadlineExtension.project_id == project.id,
        models.DeadlineExtension.status == "pending",
        models.DeadlineExtension.requested_due_date <= requested_date,
    ).update({models.DeadlineExtension.status: "superseded"})
    if notify and previous != requested_date:
        add_schedule_notifications(db, project, notify, actor, "due_date", previous, requested_date)


def save_extension(db: Session, extension: models.DeadlineExtension, recipients: set[int], notices: set[int]) -> schemas.DeadlineExtensionOut:
    db.flush()
    result = schemas.DeadlineExtensionOut.model_validate(extension)
    db.commit()
    from_thread.run_sync(publish_projects_changed, recipients)
    publish_notifications(notices)
    return result


@router.post("/", response_model=schemas.DeadlineExtensionOut, status_code=status.HTTP_201_CREATED)
def create_deadline_extension(
    request: schemas.DeadlineExtensionCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    actor_id = current_user.id
    project = lock_project(db, request.project_id)
    recipients = project_recipients(db, project)
    if actor_id not in recipients:
        raise HTTPException(status_code=404, detail="Project not found.")
    if project.is_completed:
        raise HTTPException(status_code=409, detail="Completed projects cannot be extended.")
    validate_deadline(project, request.requested_due_date)

    is_team = has_invitation_history(db, project.id)
    owner_position = db.query(models.User.position).filter_by(id=project.leader_id).scalar()
    mode = deadline_permissions(
        project, is_owner=project.leader_id == actor_id, is_team=is_team, owner_position=owner_position,
    )["deadline_extension_mode"]
    if mode == "none":
        raise HTTPException(status_code=403, detail="You cannot extend this project.")

    extension = models.DeadlineExtension(
        project_id=project.id, user_id=actor_id, requested_due_date=request.requested_due_date,
        reason=request.reason, status="pending" if mode == "request" else "applied",
    )
    before = project_notice_views(db, project.id)
    if mode == "request":
        duplicate = db.query(models.DeadlineExtension.id).filter_by(
            project_id=project.id, user_id=actor_id, status="pending",
            requested_due_date=request.requested_due_date, reason=request.reason,
        ).first()
        if duplicate:
            raise HTTPException(status_code=409, detail="An identical extension request is already pending.")
        db.add(extension)
        db.flush()
        add_notification(
            db, project, project.leader_id, "deadline_extension_requested",
            f'{current_user.name} requested a deadline of {request.requested_due_date.isoformat()} for "{project.title}".',
            schemas.ExtensionRequestEvent(project_title=project.title, sender=current_user.name,
                                          submission_deadline=project.due_date),
            extension_id=extension.id,
        )
        notices = {project.leader_id}
    else:
        notices = (recipients | {actor_id}) if is_team else set()
        apply_extension(db, project, request.requested_due_date, notices, current_user)
        db.add(extension)
    notices |= changed_notice_recipients(db, project.id, before)
    return save_extension(db, extension, recipients, notices)


@router.patch("/{extension_id}", response_model=schemas.DeadlineExtensionOut)
def decide_deadline_extension(
    extension_id: int,
    decision: schemas.DeadlineExtensionDecision,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    actor_id = current_user.id
    project_id = db.query(models.DeadlineExtension.project_id).join(models.Project).filter(
        models.DeadlineExtension.id == extension_id, models.Project.leader_id == actor_id,
    ).scalar()
    if project_id is None:
        raise HTTPException(status_code=404, detail="Extension request not found.")

    project = lock_project(db, project_id)
    if project.is_completed:
        raise HTTPException(status_code=409, detail="Completed projects cannot receive extension decisions.")
    owner_position = db.query(models.User.position).filter_by(id=project.leader_id).scalar()
    if project.leader_id != actor_id or owner_position != "manager" or not has_invitation_history(db, project.id):
        raise HTTPException(status_code=403, detail="Only the manager who owns this Team Project can decide its requests.")

    extension = db.get(models.DeadlineExtension, extension_id)
    if extension is None or extension.status != "pending":
        raise HTTPException(status_code=409, detail="This extension request is no longer pending.")
    recipients = project_recipients(db, project)
    if extension.user_id == actor_id or extension.user_id not in recipients:
        raise HTTPException(status_code=409, detail="The requester is no longer eligible.")
    before = project_notice_views(db, project.id)
    notices = {extension.user_id}
    if decision.status == "approved":
        if decision.expected_due_date != project.due_date:
            raise HTTPException(status_code=409, detail="The deadline changed. Review the latest deadline before approving.")
        if extension.requested_due_date is None:
            raise HTTPException(status_code=409, detail="The request has no valid deadline.")
        if not extension.reason or not extension.reason.strip():
            raise HTTPException(status_code=409, detail="The request has no extension reason.")
        validate_deadline(project, extension.requested_due_date)
        extension.status = "approved"
        schedule_recipients = (recipients | {actor_id}) - {extension.user_id}
        apply_extension(db, project, extension.requested_due_date, schedule_recipients, current_user)
        notices |= schedule_recipients
    else:
        extension.status = "rejected"
    mark_request_notice_read(db, actor_id, deadline_extension_id=extension.id)
    add_notification(
        db, project, extension.user_id, f"deadline_extension_{decision.status}",
        f'Your deadline extension request for "{project.title}" was {decision.status}.',
        schemas.NotificationEvent(project_title=project.title, sender=current_user.name, result=decision.status),
        extension_id=extension.id,
    )
    notices |= changed_notice_recipients(db, project.id, before)
    return save_extension(db, extension, recipients, notices)
