from asyncio import Queue
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Literal

ChangeEvent = Literal["projects.changed", "invitations.changed"]

# Subscriptions and publishing run on the API worker's event loop.
_subscribers: dict[int, set[Queue[set[ChangeEvent]]]] = {}


@contextmanager
def subscribe_to_projects(user_id: int) -> Iterator[Queue[set[ChangeEvent]]]:
    pending = Queue[set[ChangeEvent]](maxsize=1)
    subscriptions = _subscribers.setdefault(user_id, set())
    subscriptions.add(pending)
    try:
        yield pending
    finally:
        subscriptions.remove(pending)
        if not subscriptions:
            del _subscribers[user_id]


def publish_change(recipients: set[int], event: ChangeEvent) -> None:
    for user_id in recipients:
        for pending in _subscribers.get(user_id, ()):
            # Coalesce repeats without losing a pending refresh for a different event type.
            events = pending.get_nowait() if pending.full() else set()
            events.add(event)
            pending.put_nowait(events)


def publish_projects_changed(recipients: set[int]) -> None:
    publish_change(recipients, "projects.changed")


def publish_invitations_changed(recipients: set[int]) -> None:
    publish_change(recipients, "invitations.changed")
