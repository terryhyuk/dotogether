import asyncio
from collections.abc import AsyncIterator
from datetime import date
from time import time
from typing import Annotated

from anyio import to_thread
from fastapi import APIRouter, Depends, HTTPException, Path
from fastapi.security import HTTPAuthorizationCredentials
from fastapi.sse import EventSourceResponse, ServerSentEvent

from app.database import SessionLocal
from app import models, schemas
from app.routers.auth import authenticate_user, bearer_scheme
from app.utils.employee_schedules import read_employee_schedule, schedule_month
from app.utils.project_events import ChangeEvent, subscribe_to_employee_schedules, subscribe_to_projects

router = APIRouter(prefix="/events", tags=["Events"])


def stream_identity(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
) -> tuple[int, int]:
    # No database session or ORM object is held open by the stream.
    with SessionLocal() as db:
        user, expires_at = authenticate_user(credentials, db)
        return user.id, expires_at


async def project_subscription(
    identity: Annotated[tuple[int, int], Depends(stream_identity)],
) -> AsyncIterator[tuple[asyncio.Queue[set[ChangeEvent]], int]]:
    user_id, expires_at = identity
    with subscribe_to_projects(user_id) as pending:
        yield pending, expires_at


@router.get("/projects", response_class=EventSourceResponse)
async def project_events(
    subscription: Annotated[tuple[asyncio.Queue[set[ChangeEvent]], int], Depends(project_subscription)],
    include_notifications: bool = False,
) -> AsyncIterator[ServerSentEvent]:
    async for event in recipient_events(subscription, notification_stream=None if include_notifications else False):
        yield event


@router.get("/notifications", response_class=EventSourceResponse)
async def notification_events(
    subscription: Annotated[tuple[asyncio.Queue[set[ChangeEvent]], int], Depends(project_subscription)],
) -> AsyncIterator[ServerSentEvent]:
    async for event in recipient_events(subscription, notification_stream=True):
        yield event


async def recipient_events(
    subscription: tuple[asyncio.Queue[set[ChangeEvent]], int], *, notification_stream: bool | None,
) -> AsyncIterator[ServerSentEvent]:
    pending, expires_at = subscription
    if time() >= expires_at:
        return

    yield ServerSentEvent(event="ready", data={})
    while (remaining := expires_at - time()) > 0:
        try:
            events = await asyncio.wait_for(pending.get(), timeout=remaining)
        except TimeoutError:
            break
        for event in sorted(events):
            if time() >= expires_at:
                return
            if notification_stream is None or (event == "notifications.changed") == notification_stream:
                yield ServerSentEvent(event=event, data={})


def schedule_snapshot(viewer_id: int, user_id: int, month: tuple[date, date]) -> schemas.EmployeeSchedule:
    with SessionLocal() as db:
        viewer = db.get(models.User, viewer_id)
        if viewer is None:
            raise HTTPException(status_code=401, detail="Authentication required.")
        return read_employee_schedule(db, viewer, user_id, month)


async def employee_schedule_subscription(
    identity: Annotated[tuple[int, int], Depends(stream_identity)],
    user_id: Annotated[int, Path(gt=0, le=2_147_483_647)],
    month: Annotated[tuple[date, date], Depends(schedule_month)],
) -> AsyncIterator[tuple[asyncio.Queue[None], schemas.EmployeeSchedule]]:
    with subscribe_to_employee_schedules() as pending:
        snapshot = await to_thread.run_sync(schedule_snapshot, identity[0], user_id, month)
        yield pending, snapshot


@router.get("/employee-schedules/{user_id}", response_class=EventSourceResponse)
async def employee_schedule_events(
    identity: Annotated[tuple[int, int], Depends(stream_identity)],
    user_id: Annotated[int, Path(gt=0, le=2_147_483_647)],
    month: Annotated[tuple[date, date], Depends(schedule_month)],
    subscription: Annotated[
        tuple[asyncio.Queue[None], schemas.EmployeeSchedule], Depends(employee_schedule_subscription),
    ],
) -> AsyncIterator[ServerSentEvent]:
    viewer_id, expires_at = identity
    pending, previous = subscription
    if time() >= expires_at:
        return
    yield ServerSentEvent(event="ready", data={})

    while (remaining := expires_at - time()) > 0:
        try:
            await asyncio.wait_for(pending.get(), timeout=remaining)
        except TimeoutError:
            return
        try:
            snapshot = await to_thread.run_sync(schedule_snapshot, viewer_id, user_id, month)
        except HTTPException:
            # Reconnecting returns the corresponding HTTP authorization error.
            return
        if time() >= expires_at:
            return
        if snapshot != previous:
            previous = snapshot
            yield ServerSentEvent(event="schedule.changed", data={})
