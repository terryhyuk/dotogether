from datetime import date

from anyio import from_thread
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app import models, schemas
from app.utils.project_events import publish_change


def add_notification(
    db: Session, project: models.Project, recipient: int, kind: str, info: str,
    event: schemas.NotificationEvent, *, invitation_id: int | None = None, extension_id: int | None = None,
) -> None:
    db.add(models.Notification(
        project_id=project.id, user_id=recipient, type=kind, info=info,
        event_data=event.model_dump(mode="json"), collaboration_request_id=invitation_id,
        deadline_extension_id=extension_id,
    ))


def add_schedule_notifications(
    db: Session, project: models.Project, recipients: set[int], actor: models.User,
    field: str, previous: date | None, new: date,
) -> None:
    label = "start date" if field == "start_date" else "deadline"
    snapshot = schemas.ScheduleChangeEvent(
        project_title=project.title, sender=actor.name, field=field,
        previous_date=previous, new_date=new,
    )
    for recipient in recipients:
        add_notification(db, project, recipient, "project_schedule_changed",
                         f'The {label} for "{project.title}" changed to {new.isoformat()}.', snapshot)


def notification_item(row: models.Notification) -> schemas.NotificationOut:
    event = row.event_data or {}
    return schemas.NotificationOut(
        id=row.id, type=row.type, summary=row.info, sender=event.get("sender"),
        project_title=event.get("project_title"), created_at=row.created_at, is_read=row.is_read,
    )


def request_details(
    row: models.Notification, project: models.Project, viewer: models.User,
    invitation: models.CollaborationRequest | None, extension: models.DeadlineExtension | None,
    accepted: bool,
) -> schemas.NotificationRequestDetails | None:
    owner = viewer.id == project.leader_id
    if invitation is not None and invitation.project_id == project.id and (owner or invitation.user_id == viewer.id):
        pending = invitation.status == "pending" and not project.is_completed
        can_act = pending and invitation.user_id == viewer.id and row.type == "project_invitation"
        live = owner or accepted or can_act
        return schemas.NotificationRequestDetails(
            kind="invitation", status="unavailable" if invitation.status == "pending" and not pending else invitation.status,
            project_title=project.title if live else None,
            description=project.description if live else None, start_date=project.start_date if live else None,
            due_date=project.due_date if live else None, request_id=invitation.id if can_act else None,
        )
    if extension is None or extension.project_id != project.id or not (owner or accepted):
        return None
    pending = extension.status == "pending"
    actionable = (
        row.type == "deadline_extension_requested" and owner and viewer.position == "manager"
        and pending and not project.is_completed and extension.user_id != viewer.id and accepted
    )
    # For extension projections, accepted describes the requester. A non-owner must be that requester.
    can_approve = bool(
        actionable and extension.requested_due_date and project.due_date
        and extension.requested_due_date > project.due_date
        and (project.start_date is None or extension.requested_due_date >= project.start_date)
        and extension.reason and extension.reason.strip()
    )
    baseline = project.due_date if pending else (row.event_data or {}).get("submission_deadline")
    if isinstance(baseline, str):
        baseline = date.fromisoformat(baseline)
    days = (extension.requested_due_date - baseline).days if baseline and extension.requested_due_date else None
    return schemas.NotificationRequestDetails(
        kind="extension", status=extension.status, project_title=project.title, description=project.description,
        start_date=project.start_date, due_date=project.due_date, requested_due_date=extension.requested_due_date,
        extension_days=days, historical_period=not pending and days is not None,
        reason=extension.reason, request_id=extension.id if actionable else None, can_approve=can_approve,
    )


def linked_details(db: Session, rows: list[models.Notification]) -> dict[int, schemas.NotificationRequestDetails | None]:
    result: dict[int, schemas.NotificationRequestDetails | None] = dict.fromkeys(row.id for row in rows)
    linked = [row for row in rows if row.project_id and (row.collaboration_request_id or row.deadline_extension_id)]
    if not linked:
        return result
    projects = {row.id: row for row in db.query(models.Project).filter(
        models.Project.id.in_({row.project_id for row in linked})).all()}
    viewers = {row.id: row for row in db.query(models.User).filter(
        models.User.id.in_({row.user_id for row in linked})).all()}
    invitations = {row.id: row for row in db.query(models.CollaborationRequest).filter(
        models.CollaborationRequest.id.in_({row.collaboration_request_id for row in linked})).all()}
    extensions = {row.id: row for row in db.query(models.DeadlineExtension).filter(
        models.DeadlineExtension.id.in_({row.deadline_extension_id for row in linked})).all()}
    accepted = set(db.query(models.CollaborationRequest.project_id, models.CollaborationRequest.user_id).filter(
        models.CollaborationRequest.project_id.in_(projects), models.CollaborationRequest.status == "accepted",
    ).all())
    for row in linked:
        project, viewer = projects.get(row.project_id), viewers.get(row.user_id)
        if project is None or viewer is None:
            continue
        invitation = invitations.get(row.collaboration_request_id)
        extension = extensions.get(row.deadline_extension_id)
        if extension is not None and viewer.id not in (project.leader_id, extension.user_id):
            continue
        participant = extension.user_id if extension else viewer.id
        result[row.id] = request_details(row, project, viewer, invitation, extension,
                                         (project.id, participant) in accepted)
    return result


def project_notice_views(db: Session, project_id: int) -> dict[int, tuple[int, object]]:
    rows = db.query(models.Notification).filter(
        models.Notification.project_id == project_id,
        or_(models.Notification.collaboration_request_id.is_not(None), models.Notification.deadline_extension_id.is_not(None)),
    ).all()
    details = linked_details(db, rows)
    return {row.id: (row.user_id, (row.is_read, details[row.id])) for row in rows}


def changed_notice_recipients(db: Session, project_id: int, before: dict[int, tuple[int, object]]) -> set[int]:
    db.flush()
    after = project_notice_views(db, project_id)
    return {owner for key, (owner, detail) in after.items() if (owner, detail) != before.get(key)}


def mark_request_notice_read(db: Session, user_id: int, **request: int) -> None:
    db.query(models.Notification).filter_by(user_id=user_id, is_read=False, **request).update(
        {models.Notification.is_read: True},
    )


def publish_notifications(recipients: set[int]) -> None:
    if recipients:
        from_thread.run_sync(publish_change, recipients, "notifications.changed")
