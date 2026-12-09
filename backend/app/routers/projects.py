
from datetime import UTC, datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Response, status
from anyio import from_thread
from sqlalchemy.orm import Session
from sqlalchemy import and_, func, or_

from app.database import get_db
from app import models, schemas
from app.routers.auth import get_current_user
from app.utils.deadlines import deadline_permissions
from app.utils.invitations import add_pending_invitations, has_invitation_history
from app.utils.notifications import (
    add_notification, add_schedule_notifications, changed_notice_recipients,
    project_notice_views, publish_notifications,
)
from app.utils.project_events import publish_change, publish_invitations_changed, publish_projects_changed

router = APIRouter(prefix="/projects", tags=["Projects"])


def project_recipients(db: Session, project: models.Project) -> set[int]:
    accepted = db.query(models.CollaborationRequest.user_id).filter(
        models.CollaborationRequest.project_id == project.id,
        models.CollaborationRequest.status == "accepted",
    )
    recipients = {project.leader_id}
    recipients.update(user_id for user_id, in accepted)
    return recipients


@router.get("/{project_id}/team", response_model=schemas.ProjectTeamOut)
def get_project_team(
    project_id: int,
    response: Response,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    response.headers["Cache-Control"] = "no-store"
    project = db.query(models.Project).filter_by(id=project_id).first()
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    has_team_history = db.query(models.CollaborationRequest.id).filter_by(project_id=project_id).first()
    if has_team_history is None:
        raise HTTPException(status_code=404, detail="Project not found.")

    if project.leader_id != current_user.id:
        accepted = db.query(models.CollaborationRequest.id).filter_by(
            project_id=project_id, user_id=current_user.id, status="accepted",
        ).first()
        if accepted is None:
            raise HTTPException(status_code=404, detail="Project not found.")

    leader = db.get(models.User, project.leader_id)
    if leader is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    members = db.query(models.User).join(
        models.CollaborationRequest, models.CollaborationRequest.user_id == models.User.id,
    ).filter(
        models.CollaborationRequest.project_id == project_id,
        models.CollaborationRequest.status == "accepted",
        models.User.id != project.leader_id,
    ).distinct().order_by(models.User.name, models.User.id).all()

    return schemas.ProjectTeamOut(
        leader=schemas.InviteeOut.model_validate(leader),
        members=[schemas.InviteeOut.model_validate(member) for member in members],
    )


# [CREATE] Create a new project
@router.post("/", response_model=schemas.ProjectListItem, status_code=status.HTTP_201_CREATED)
def create_project(
    req: schemas.ProjectCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    owner_id = current_user.id
    project = models.Project(
        **req.model_dump(exclude={"invitee_ids", "personal_color"}),
        leader_id=owner_id
    )

    db.add(project)
    db.flush()
    invitees = add_pending_invitations(db, project, req.invitee_ids)
    color = req.personal_color.upper() if req.personal_color else None
    if color:
        db.add(models.ProjectPreference(user_id=owner_id, project_id=project.id, color=color))
    db.commit()
    from_thread.run_sync(publish_projects_changed, {owner_id})
    if invitees:
        from_thread.run_sync(publish_invitations_changed, invitees | {owner_id})
        publish_notifications(invitees)
    db.refresh(project)

    return schemas.ProjectListItem(
        **schemas.ProjectOut.model_validate(project).model_dump(),
        project_type="team" if invitees else "personal",
        can_manage_invitations=bool(invitees),
        can_leave_project=False,
        is_owner=True,
        pending_deadline_count=0,
        personal_color=color,
        **deadline_permissions(project, is_owner=True, is_team=bool(invitees), owner_position=current_user.position),
    )


# [READ] Get my projects
@router.get("/", response_model=list[schemas.ProjectListItem])
def get_my_projects(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    user_id = current_user.id

    # Get project IDs where the user accepted collaboration invitations
    invited_project_ids = (
        db.query(models.CollaborationRequest.project_id)
        .filter(
            models.CollaborationRequest.user_id == user_id,
            models.CollaborationRequest.status == "accepted",
        )
    )

    has_invitation_history = db.query(models.CollaborationRequest.id).filter(
        models.CollaborationRequest.project_id == models.Project.id,
    ).exists()

    pending_deadlines = (
        db.query(
            models.DeadlineExtension.project_id,
            func.count(models.DeadlineExtension.id).label("count"),
        )
        .join(models.Project)
        .filter(models.Project.leader_id == user_id, models.DeadlineExtension.status == "pending")
        .group_by(models.DeadlineExtension.project_id)
        .subquery()
    )

    preference = models.ProjectPreference
    projects = (
        db.query(models.Project, has_invitation_history, models.User.position, pending_deadlines.c.count, preference.color)
        .join(models.Project.leader)
        .outerjoin(pending_deadlines, pending_deadlines.c.project_id == models.Project.id)
        .outerjoin(preference, and_(preference.project_id == models.Project.id, preference.user_id == user_id))
        .filter(
            or_(
                models.Project.leader_id == user_id,
                models.Project.id.in_(invited_project_ids),
            )
        )
        .order_by(models.Project.id)
        .all()
    )

    return [
        schemas.ProjectListItem(
            **schemas.ProjectOut.model_validate(project).model_dump(),
            project_type="team" if has_history else "personal",
            can_manage_invitations=has_history and project.leader_id == user_id and not project.is_completed,
            can_leave_project=project.leader_id != user_id and not project.is_completed,
            is_owner=project.leader_id == user_id,
            pending_deadline_count=pending_count or 0,
            personal_color=color,
            **deadline_permissions(
                project, is_owner=project.leader_id == user_id, is_team=has_history, owner_position=owner_position,
            ),
        )
        for project, has_history, owner_position, pending_count, color in projects
    ]


@router.put("/{project_id}/preference", response_model=schemas.ProjectPreferenceUpdate)
def update_project_preference(
    project_id: int,
    preference: schemas.ProjectPreferenceUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    if not 0 < project_id <= 2_147_483_647:
        raise HTTPException(status_code=404, detail="Project not found.")
    project = db.query(models.Project).filter_by(id=project_id).with_for_update().first()
    user_id = current_user.id
    if project is None or user_id not in project_recipients(db, project):
        raise HTTPException(status_code=404, detail="Project not found.")

    color = preference.color.upper() if preference.color else None
    saved = db.get(models.ProjectPreference, (user_id, project_id))
    if saved is not None and color is None:
        db.delete(saved)
    elif saved is None and color is not None:
        db.add(models.ProjectPreference(user_id=user_id, project_id=project_id, color=color))
    elif saved is not None and saved.color != color:
        saved.color = color
    else:
        return schemas.ProjectPreferenceUpdate(color=color)

    db.commit()
    # Keep cosmetic changes on the owner's private stream, outside organizational invalidation.
    from_thread.run_sync(publish_change, {user_id}, "projects.changed")
    return schemas.ProjectPreferenceUpdate(color=color)


def pending_invitees(db: Session, project_id: int) -> set[int]:
    pending = db.query(models.CollaborationRequest.user_id).filter_by(
        project_id=project_id, status="pending",
    )
    return {user_id for user_id, in pending}


def validate_project_update(db: Session, project: models.Project, req: schemas.ProjectUpdate) -> None:
    if project.is_completed:
        raise HTTPException(status_code=409, detail="Completed projects cannot be changed.")

    if req.original_date is not None:
        if (
            project.start_date is None
            or project.start_date != project.due_date
            or has_invitation_history(db, project.id)
        ):
            raise HTTPException(status_code=409, detail="Only single-day Personal Projects can be rescheduled.")
        if project.start_date != req.original_date:
            raise HTTPException(status_code=409, detail="The project date changed. Refresh the calendar and try again.")
    elif req.start_date is not None and project.due_date is not None and req.start_date > project.due_date:
        raise HTTPException(status_code=422, detail="Start Date must be on or before End Date.")


def complete_project(db: Session, project: models.Project, timezone_name: str | None) -> None:
    try:
        zone = UTC if timezone_name is None else ZoneInfo(timezone_name)
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise HTTPException(status_code=422, detail="Provide a valid IANA completion timezone.") from exc

    start, deadline = project.start_date, project.due_date
    if start is not None and deadline is not None and start <= deadline:
        today = datetime.now(UTC).astimezone(zone).date()
        project.due_date = min(deadline, max(start, today))

    db.query(models.DeadlineExtension).filter_by(project_id=project.id, status="pending").update(
        {models.DeadlineExtension.status: "closed"},
    )


# [UPDATE] Update project details
@router.put("/{project_id}", response_model=schemas.ProjectOut)
def update_project(
    project_id: int,
    req: schemas.ProjectUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    project = db.query(models.Project).filter(
        models.Project.id == project_id
    ).with_for_update().first()

    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    # Check if the current user is the project leader
    if project.leader_id != current_user.id:
        raise HTTPException(
            status_code=403,
            detail="Not authorized to modify this project"
        )

    validate_project_update(db, project, req)
    before = project_notice_views(db, project_id)
    previous_start = project.start_date
    update_data = req.model_dump(
        include={"title", "description", "start_date", "due_date", "is_completed"},
        exclude_unset=True,
    )
    for key, value in update_data.items():
        setattr(project, key, value)

    if req.is_completed:
        complete_project(db, project, req.completion_timezone)

    recipients = project_recipients(db, project)
    invitees = pending_invitees(db, project.id) if req.is_completed else set()
    schedule_recipients = set()
    if (not req.is_completed and project.start_date is not None and project.start_date != previous_start
            and has_invitation_history(db, project_id)):
        schedule_recipients = recipients | {current_user.id}
        add_schedule_notifications(db, project, schedule_recipients, current_user,
                                   "start_date", previous_start, project.start_date)
    notices = changed_notice_recipients(db, project_id, before) | schedule_recipients
    result = schemas.ProjectOut.model_validate(project)
    db.commit()
    from_thread.run_sync(publish_projects_changed, recipients)
    if invitees:
        from_thread.run_sync(publish_invitations_changed, invitees)

    publish_notifications(notices)
    return result


# [DELETE] Delete a project
@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(
    project_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    project = db.query(models.Project).filter(
        models.Project.id == project_id
    ).with_for_update().first()

    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    # Check if the current user is the project leader
    if project.leader_id != current_user.id:
        raise HTTPException(
            status_code=403,
            detail="Not authorized to delete this project"
        )

    recipients = project_recipients(db, project)
    invitees = pending_invitees(db, project.id)
    notice_recipients = {owner for owner, in db.query(models.Notification.user_id)
                         .filter_by(project_id=project_id).distinct()}
    snapshot = schemas.NotificationEvent(project_title=project.title, sender=current_user.name, result="deleted")
    deletion_recipients = recipients - {project.leader_id}
    for recipient in deletion_recipients:
        add_notification(db, project, recipient, "project_deleted",
                         f'The project "{project.title}" was deleted.', snapshot)
    db.flush()
    db.delete(project)
    db.commit()
    from_thread.run_sync(publish_projects_changed, recipients)
    if invitees:
        from_thread.run_sync(publish_invitations_changed, invitees)

    publish_notifications(notice_recipients | deletion_recipients)
    return None
