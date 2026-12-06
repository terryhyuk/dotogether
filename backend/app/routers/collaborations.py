from anyio import from_thread
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session, joinedload

from app import models, schemas
from app.database import get_db
from app.routers.auth import get_current_user
from app.utils.invitations import add_pending_invitations, lock_owned_team_project, record_invitation_response
from app.utils.project_events import publish_invitations_changed, publish_projects_changed

router = APIRouter(prefix="/collaborations", tags=["Collaborations"])


@router.post("/invite", status_code=status.HTTP_204_NO_CONTENT)
def invite_collaborators(
    req: schemas.CollaborationInvite,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    owner_id = current_user.id
    project = lock_owned_team_project(db, req.project_id, owner_id)
    recipients = add_pending_invitations(db, project, req.invitee_ids)
    db.commit()
    from_thread.run_sync(publish_invitations_changed, recipients | {owner_id})


@router.get("/pending", response_model=list[schemas.PendingInvitationOut])
def get_pending_invites(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    invitations = db.query(
        models.CollaborationRequest.id,
        models.Project.title.label("project_title"),
        models.CollaborationRequest.invited_at,
    ).join(models.Project).filter(
        models.CollaborationRequest.user_id == current_user.id,
        models.CollaborationRequest.status == "pending",
        models.Project.is_completed.is_(False),
    ).order_by(models.CollaborationRequest.id.desc()).all()
    return [schemas.PendingInvitationOut(**row._mapping) for row in invitations]


@router.get("/project/{project_id}", response_model=list[schemas.ProjectInvitationOut])
def get_project_invitations(
    project_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    project = db.query(models.Project.id).filter_by(id=project_id, leader_id=current_user.id).first()
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    invitations = db.query(models.CollaborationRequest).options(
        joinedload(models.CollaborationRequest.user),
    ).filter_by(project_id=project_id).order_by(models.CollaborationRequest.id.desc()).all()
    return [
        schemas.ProjectInvitationOut(
            **schemas.CollaborationOut.model_validate(invitation).model_dump(),
            invitee=schemas.InviteeOut.model_validate(invitation.user),
        )
        for invitation in invitations
    ]


@router.post("/{request_id}/cancel", status_code=status.HTTP_204_NO_CONTENT)
def cancel_invitation(
    request_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    owner_id = current_user.id
    project_id = db.query(models.CollaborationRequest.project_id).join(models.Project).filter(
        models.CollaborationRequest.id == request_id,
        models.Project.leader_id == owner_id,
    ).scalar()
    if project_id is None:
        raise HTTPException(status_code=404, detail="Invitation not found.")

    lock_owned_team_project(db, project_id, owner_id)
    invitation = db.get(models.CollaborationRequest, request_id)
    if invitation is None or invitation.status != "pending":
        raise HTTPException(status_code=409, detail="Only pending invitations can be cancelled.")

    invitee_id = invitation.user_id
    invitation.status = "cancelled"
    db.commit()
    from_thread.run_sync(publish_invitations_changed, {owner_id, invitee_id})


@router.post("/{request_id}/respond", status_code=status.HTTP_204_NO_CONTENT)
def respond_to_invitation(
    request_id: int,
    response: schemas.InvitationResponse,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    invitee_id = current_user.id
    owner_id = record_invitation_response(db, request_id, current_user, response)
    db.commit()
    from_thread.run_sync(publish_invitations_changed, {owner_id, invitee_id})
    if response.status == "accepted":
        from_thread.run_sync(publish_projects_changed, {invitee_id})
