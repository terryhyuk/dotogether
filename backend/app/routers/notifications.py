from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Response
from sqlalchemy import tuple_
from sqlalchemy.orm import Session

from app import models, schemas
from app.database import get_db
from app.routers.auth import get_current_user
from app.utils.notifications import linked_details, notification_item, publish_notifications

router = APIRouter(prefix="/notifications", tags=["Notifications"])
Viewer = Annotated[models.User, Depends(get_current_user)]
Database = Annotated[Session, Depends(get_db)]
NotificationId = Annotated[int, Path(gt=0, le=2_147_483_647)]


def owned(db: Session, viewer: models.User):
    return db.query(models.Notification).filter_by(user_id=viewer.id)


@router.get("", response_model=schemas.NotificationPage)
def list_notifications(
    response: Response, db: Database, viewer: Viewer,
    limit: Annotated[int, Query(ge=1, le=100)] = 30,
    cursor: Annotated[str | None, Query(max_length=80)] = None,
):
    response.headers["Cache-Control"] = "no-store"
    model = models.Notification
    query = owned(db, viewer)
    if cursor is not None:
        try:
            raw_time, raw_id = cursor.split("/")
            timestamp, cursor_id = datetime.fromisoformat(raw_time), int(raw_id)
            if not timestamp.tzinfo or not 0 < cursor_id <= 2_147_483_647:
                raise ValueError
        except ValueError:
            raise HTTPException(status_code=422, detail="Invalid notification cursor.") from None
        query = query.filter(tuple_(model.created_at, model.id) < tuple_(timestamp, cursor_id))

    rows = query.order_by(model.created_at.desc(), model.id.desc()).limit(limit + 1).all()
    boundary = rows[limit - 1] if len(rows) > limit else None
    return schemas.NotificationPage(
        items=[notification_item(row) for row in rows[:limit]],
        next_cursor=f"{boundary.created_at.isoformat()}/{boundary.id}" if boundary else None,
    )


@router.get("/unread-count", response_model=schemas.NotificationUnreadCount)
def unread_count(response: Response, db: Database, viewer: Viewer):
    response.headers["Cache-Control"] = "no-store"
    return schemas.NotificationUnreadCount(unread_count=owned(db, viewer).filter_by(is_read=False).count())


@router.get("/{notification_id}", response_model=schemas.NotificationDetail)
def notification_detail(notification_id: NotificationId, response: Response, db: Database, viewer: Viewer):
    row = owned(db, viewer).filter_by(id=notification_id).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Notification not found.")
    response.headers["Cache-Control"] = "no-store"
    event = row.event_data or {}
    return schemas.NotificationDetail(
        **notification_item(row).model_dump(), request=linked_details(db, [row])[row.id],
        schedule=schemas.ScheduleChangeEvent.model_validate(event)
        if row.type == "project_schedule_changed" and "field" in event else None,
        result=event.get("result"),
    )


@router.patch("/{notification_id}", response_model=schemas.NotificationReadState)
def read_notification(notification_id: NotificationId, update: schemas.NotificationRead, db: Database, viewer: Viewer):
    row = owned(db, viewer).filter_by(id=notification_id).with_for_update().first()
    if row is None:
        raise HTTPException(status_code=404, detail="Notification not found.")
    if not row.is_read:
        recipient = row.user_id
        row.is_read = update.is_read
        db.commit()
        publish_notifications({recipient})
    return schemas.NotificationReadState(is_read=True)
