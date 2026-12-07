
from fastapi import APIRouter, Depends, HTTPException, status
from anyio import from_thread
from sqlalchemy.orm import Session
from sqlalchemy import or_

from app.database import get_db
from app import models, schemas
from app.routers.auth import get_current_user
from app.utils.invitations import add_pending_invitations
from app.utils.project_events import publish_invitations_changed, publish_projects_changed

router = APIRouter(prefix="/projects", tags=["Projects"])


def project_recipients(db: Session, project: models.Project) -> set[int]:
    accepted = db.query(models.CollaborationRequest.user_id).filter(
        models.CollaborationRequest.project_id == project.id,
        models.CollaborationRequest.status == "accepted",
    )
    recipients = {project.leader_id}
    recipients.update(user_id for user_id, in accepted)
    return recipients


# [CREATE] Create a new project
@router.post("/", response_model=schemas.ProjectListItem, status_code=status.HTTP_201_CREATED)
def create_project(
    req: schemas.ProjectCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    owner_id = current_user.id
    project = models.Project(
        **req.model_dump(exclude={"invitee_ids"}),
        leader_id=owner_id
    )

    db.add(project)
    db.flush()
    invitees = add_pending_invitations(db, project, req.invitee_ids)
    db.commit()
    from_thread.run_sync(publish_projects_changed, {owner_id})
    if invitees:
        from_thread.run_sync(publish_invitations_changed, invitees | {owner_id})
    db.refresh(project)

    return schemas.ProjectListItem(
        **schemas.ProjectOut.model_validate(project).model_dump(),
        project_type="team" if invitees else "personal",
        can_manage_invitations=bool(invitees),
        can_leave_project=False,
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

    projects = (
        db.query(models.Project, has_invitation_history)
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
        )
        for project, has_history in projects
    ]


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

    # Update only the fields explicitly provided in the request
    update_data = req.model_dump(exclude_unset=True)

    if project.is_completed:
        raise HTTPException(status_code=409, detail="Completed projects cannot be changed.")
    if "due_date" in update_data:
        raise HTTPException(status_code=422, detail="Deadlines cannot be changed through this endpoint.")

    for key, value in update_data.items():
        setattr(project, key, value)

    recipients = project_recipients(db, project)
    db.commit()
    from_thread.run_sync(publish_projects_changed, recipients)
    db.refresh(project)

    return project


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
    pending = db.query(models.CollaborationRequest.user_id).filter_by(
        project_id=project.id, status="pending",
    )
    invitees = {user_id for user_id, in pending}
    db.delete(project)
    db.commit()
    from_thread.run_sync(publish_projects_changed, recipients)
    if invitees:
        from_thread.run_sync(publish_invitations_changed, invitees)

    return None
