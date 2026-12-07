from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app import models, schemas
from app.database import get_db
from app.routers.auth import get_current_user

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
