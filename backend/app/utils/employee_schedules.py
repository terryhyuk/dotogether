from calendar import monthrange
from datetime import date
from typing import Annotated

from fastapi import HTTPException, Query
from sqlalchemy import and_, literal, or_
from sqlalchemy.orm import Session

from app import models, schemas


def schedule_month(month: Annotated[str, Query(pattern=r"^[0-9]{4}-(0[1-9]|1[0-2])$")]) -> tuple[date, date]:
    year, number = map(int, month.split("-"))
    if year == 0:
        raise HTTPException(status_code=422, detail="Enter a valid schedule month.")
    return date(year, number, 1), date(year, number, monthrange(year, number)[1])


def read_employee_schedule(
    db: Session, viewer: models.User, user_id: int, month: tuple[date, date],
) -> schemas.EmployeeSchedule:
    if viewer.position != "manager":
        raise HTTPException(status_code=403, detail="Employee schedules are available to managers only.")
    target = db.get(models.User, user_id)
    if target is None:
        raise HTTPException(status_code=404, detail="Schedule user not found.")

    project = models.Project
    membership = models.CollaborationRequest
    extension = models.DeadlineExtension
    target_participates = db.query(membership.id).filter(
        membership.project_id == project.id,
        membership.user_id == target.id,
        membership.status == "accepted",
    ).exists()
    department_participates = db.query(membership.id).join(
        models.User, membership.user_id == models.User.id,
    ).filter(
        membership.project_id == project.id,
        membership.user_id != project.leader_id,
        membership.status == "accepted",
        models.User.department == viewer.department,
    ).exists()
    detailed = or_(literal(viewer.department == target.department), department_participates)
    first, last = month

    rows = db.query(project, detailed, extension).outerjoin(
        extension, and_(extension.project_id == project.id, detailed),
    ).filter(
        or_(project.leader_id == target.id, target_participates),
        project.start_date <= last,
        project.due_date >= first,
        project.start_date <= project.due_date,
    ).order_by(extension.id).all()

    entries: dict[int, schemas.EmployeeScheduleDetail | schemas.EmployeeScheduleSummary] = {}
    for item, can_view_details, history in rows:
        if item.id not in entries:
            dates = dict(title=item.title, start_date=item.start_date, due_date=item.due_date)
            entries[item.id] = (
                schemas.EmployeeScheduleDetail(**dates, description=item.description, deadline_extensions=[])
                if can_view_details else schemas.EmployeeScheduleSummary(**dates)
            )
        entry = entries[item.id]
        if isinstance(entry, schemas.EmployeeScheduleDetail) and history is not None:
            entry.deadline_extensions.append(schemas.EmployeeScheduleExtension(
                requested_due_date=history.requested_due_date, status=history.status, reason=history.reason,
            ))
    # Tie-break with the authorized representation, which excludes project IDs and hidden fields.
    return sorted(entries.values(), key=lambda item: (
        item.start_date, item.due_date, item.title, item.model_dump_json(),
    ))
