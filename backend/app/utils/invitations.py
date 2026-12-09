from typing import Literal

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app import models, schemas
from app.utils.notifications import add_notification, changed_notice_recipients, mark_request_notice_read, project_notice_views


def has_invitation_history(db: Session, project_id: int) -> bool:
    return db.query(models.CollaborationRequest.id).filter_by(project_id=project_id).first() is not None


def add_pending_invitations(db: Session, project: models.Project, invitee_ids: list[int]) -> set[int]:
    recipients = set(invitee_ids)
    if len(recipients) != len(invitee_ids):
        raise HTTPException(status_code=422, detail="Select each invitee only once.")
    if project.leader_id in recipients:
        raise HTTPException(status_code=422, detail="You cannot invite yourself.")
    if not recipients:
        return recipients

    users = db.query(models.User.id).filter(models.User.id.in_(recipients)).all()
    if len(users) != len(recipients):
        raise HTTPException(status_code=422, detail="One or more invitees no longer exist.")

    duplicate = db.query(models.CollaborationRequest.id).filter(
        models.CollaborationRequest.project_id == project.id,
        models.CollaborationRequest.user_id.in_(recipients),
        models.CollaborationRequest.status.in_(("pending", "accepted")),
    ).first()
    if duplicate:
        raise HTTPException(status_code=409, detail="An invitee already has a pending invitation or is a participant.")

    invitations = [models.CollaborationRequest(project_id=project.id, user_id=user_id, status="pending")
                   for user_id in invitee_ids]
    db.add_all(invitations)
    db.flush()
    snapshot = schemas.NotificationEvent(project_title=project.title, sender=project.leader.name)
    for invitation in invitations:
        add_notification(db, project, invitation.user_id, "project_invitation",
                         f"You were invited to {project.title}.", snapshot, invitation_id=invitation.id)
    return recipients


def lock_owned_team_project(db: Session, project_id: int, user_id: int) -> models.Project:
    project = db.query(models.Project).filter_by(id=project_id, leader_id=user_id).with_for_update().first()
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    if project.is_completed:
        raise HTTPException(status_code=409, detail="Completed projects cannot be changed.")
    if not has_invitation_history(db, project.id):
        raise HTTPException(status_code=409, detail="Personal Projects do not support invitations.")
    return project


def record_invitation_response(
    db: Session,
    request_id: int,
    invitee: models.User,
    response: schemas.InvitationResponse,
) -> tuple[int, set[int]]:
    project_id = db.query(models.CollaborationRequest.project_id).filter_by(
        id=request_id, user_id=invitee.id,
    ).scalar()
    if project_id is None:
        raise HTTPException(status_code=404, detail="Invitation not found.")

    # Lock the project before inspecting the invitation status, as cancellation does.
    project = db.query(models.Project).filter_by(id=project_id).with_for_update().first()
    if project is None:
        raise HTTPException(status_code=404, detail="Invitation not found.")
    if project.is_completed:
        raise HTTPException(status_code=409, detail="Completed projects cannot receive invitation responses.")

    invitation = db.query(models.CollaborationRequest).filter_by(id=request_id, user_id=invitee.id).first()
    if invitation is None:
        raise HTTPException(status_code=404, detail="Invitation not found.")
    if invitation.status != "pending":
        raise HTTPException(status_code=409, detail="This invitation is no longer pending.")

    before = project_notice_views(db, project.id)
    invitation.status = response.status
    mark_request_notice_read(db, invitee.id, collaboration_request_id=invitation.id)
    add_notification(
        db, project, project.leader_id, f"project_invitation_{response.status}",
        f"{invitee.name} {response.status} your invitation to {project.title}.",
        schemas.NotificationEvent(project_title=project.title, sender=invitee.name, result=response.status),
        invitation_id=invitation.id,
    )
    return project.leader_id, changed_notice_recipients(db, project.id, before)


def revoke_participation(
    db: Session,
    membership: models.CollaborationRequest,
    new_status: Literal["removed", "withdrawn"],
) -> None:
    duplicate = db.query(models.CollaborationRequest.id).filter(
        models.CollaborationRequest.project_id == membership.project_id,
        models.CollaborationRequest.user_id == membership.user_id,
        models.CollaborationRequest.status == "accepted",
        models.CollaborationRequest.id != membership.id,
    ).first()
    if duplicate:
        raise HTTPException(status_code=409, detail="Conflicting active membership records.")

    membership.status = new_status
    db.query(models.DeadlineExtension).filter_by(
        project_id=membership.project_id,
        user_id=membership.user_id,
        status="pending",
    ).update({models.DeadlineExtension.status: "withdrawn"})
