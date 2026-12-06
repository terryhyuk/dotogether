from asyncio import Queue
from collections.abc import Iterator
from contextlib import contextmanager

# Subscriptions and publishing run on the API worker's event loop.
_subscribers: dict[int, set[Queue[None]]] = {}


@contextmanager
def subscribe_to_projects(user_id: int) -> Iterator[Queue[None]]:
    pending = Queue[None](maxsize=1)
    subscriptions = _subscribers.setdefault(user_id, set())
    subscriptions.add(pending)
    try:
        yield pending
    finally:
        subscriptions.remove(pending)
        if not subscriptions:
            del _subscribers[user_id]


def publish_projects_changed(recipients: set[int]) -> None:
    for user_id in recipients:
        for pending in _subscribers.get(user_id, ()):
            # A queued refresh already covers any later committed changes.
            if not pending.full():
                pending.put_nowait(None)
