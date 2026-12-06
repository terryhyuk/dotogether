import asyncio
from collections.abc import AsyncIterator
from time import time
from typing import Annotated

from fastapi import APIRouter, Depends
from fastapi.security import HTTPAuthorizationCredentials
from fastapi.sse import EventSourceResponse, ServerSentEvent

from app.database import SessionLocal
from app.routers.auth import authenticate_user, bearer_scheme
from app.utils.project_events import ChangeEvent, subscribe_to_projects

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
            yield ServerSentEvent(event=event, data={})
