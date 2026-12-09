from contextlib import contextmanager
import json
from time import time

import httpx
import jwt
import pytest
from sqlalchemy import text


@contextmanager
def stream(client, path, headers, *, timeout=2):
    with client.stream("GET", path, headers=headers, timeout=timeout) as response:
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/event-stream")
        iterator = events(response)
        assert next(iterator) == ("ready", {})
        yield iterator


def events(response):
    event = None
    data = []
    for line in response.iter_lines():
        if line.startswith("event:"):
            event = line.partition(":")[2].strip()
        elif line.startswith("data:"):
            data.append(line.partition(":")[2].strip())
        elif not line:
            if event is not None:
                yield event, json.loads("\n".join(data))
            event, data = None, []


def test_project_and_notification_stream_filters_and_recipient_scope(client, account, project, accept):
    owner, participant, outsider = account("Owner"), account("Participant"), account("Outsider")
    item = project(owner, invitee_ids=[participant[0]])
    accept(participant)
    projects = "/events/projects"
    combined = projects + "?include_notifications=true"
    path = f"/projects/{item['id']}"
    with (
        stream(client, projects, participant[1]) as calendar,
        stream(client, combined, participant[1]) as tab,
        stream(client, "/events/notifications", participant[1]) as inbox,
        stream(client, combined, outsider[1], timeout=0.6) as unrelated,
    ):
        update = client.put(path, headers=owner[1], json={"start_date": "2040-03-02"})
        assert update.status_code == 200
        assert next(inbox) == ("notifications.changed", {})
        assert next(calendar) == ("projects.changed", {})
        tab_events = [next(tab), next(tab)]
        assert sorted(tab_events, key=lambda item: item[0]) == [
            ("notifications.changed", {}), ("projects.changed", {}),
        ]
        with pytest.raises(httpx.ReadTimeout):
            next(unrelated)
        # A trailing event on either standalone stream would violate its filter.
        with pytest.raises(httpx.ReadTimeout):
            next(calendar)
        with pytest.raises(httpx.ReadTimeout):
            next(inbox)
    with stream(client, projects, participant[1]):
        [current] = client.get("/projects/", headers=participant[1]).json()
        assert current["start_date"] == "2040-03-02"


def test_private_preference_events_stay_off_other_streams(client, account, project, accept):
    owner, member = account("Owner", "manager"), account("Member")
    item = project(owner, invitee_ids=[member[0]])
    accept(member)
    schedule = f"/events/employee-schedules/{owner[0]}?month=2040-03"
    unread = "/notifications/unread-count"
    before = client.get(unread, headers=member[1]).json()
    with (
        stream(client, "/events/projects?include_notifications=true", member[1]) as private,
        stream(client, "/events/projects", member[1]) as same_user_tab,
        stream(client, "/events/projects", owner[1], timeout=0.6) as other,
        stream(client, schedule, owner[1], timeout=0.6) as organizational,
    ):
        path = f"/projects/{item['id']}/preference"
        assert client.put(path, headers=member[1], json={"color": "#123456"}).status_code == 200
        assert next(private) == next(same_user_tab) == ("projects.changed", {})
        assert client.put(path, headers=member[1], json={"color": "#123456"}).status_code == 200
        for silent in (other, organizational, private):
            with pytest.raises(httpx.ReadTimeout):
                next(silent)
    assert client.get(unread, headers=member[1]).json() == before


def test_schedule_stream_emits_only_for_changed_authorized_projection(client, account, project, accept):
    owner = account("Owner", department="Design")
    manager = account("Manager", "manager", "Dev")
    member = account("Member", department="Dev")
    item = project(owner, description="Protected", invitee_ids=[member[0]])
    membership = accept(member)
    path = f"/events/employee-schedules/{owner[0]}?month=2040-03"
    assert client.get(path, headers=member[1]).status_code == 403
    unrelated = project(manager, start_date="2040-04-01", due_date="2040-04-02")
    with stream(client, path, manager[1]) as updates:
        assert client.put(f"/projects/{unrelated['id']}", headers=manager[1],
                          json={"title": "Unrelated"}).status_code == 200
        assert client.post(f"/collaborations/{membership}/remove", headers=owner[1]).status_code == 204
        assert next(updates) == ("schedule.changed", {})
        selected = client.get(path.replace("/events/employee-schedules/", "/users/").replace(
            "?month", "/schedule?month"), headers=manager[1]).json()
        assert set(selected[0]) == {"title", "start_date", "due_date"}
        assert client.put(f"/projects/{item['id']}", headers=owner[1],
                          json={"description": "Still hidden"}).status_code == 200
        with pytest.raises(httpx.ReadTimeout):
            next(updates)


def test_stream_expires_and_reconnects_with_fresh_credentials(api, account):
    client, secret = api
    user_id, headers = account("Caller")
    expires = jwt.encode({"sub": str(user_id), "exp": int(time()) + 2}, secret, algorithm="HS256")
    path = "/events/projects"
    with stream(client, path, {"Authorization": "Bearer " + expires}, timeout=4) as updates:
        assert list(updates) == []
    assert client.get(path, headers={"Authorization": "Bearer " + expires}).status_code == 401
    with stream(client, path, headers):
        assert client.get("/projects/", headers=headers).json() == []


def test_failed_transaction_emits_no_events(client, account, database):
    owner, member = account("Owner"), account("Member")
    with database[1].begin() as connection:
        connection.execute(text("ALTER TABLE notifications ADD CHECK (type <> 'project_invitation')"))
    with stream(client, "/events/projects?include_notifications=true", owner[1], timeout=0.6) as updates:
        # The server can close the HTTP connection after returning an unhandled 500.
        failure = client.post("/projects/", headers=owner[1] | {"Connection": "close"},
                              json={"title": "Must roll back", "invitee_ids": [member[0]]})
        assert failure.status_code == 500
        assert client.get("/projects/", headers=owner[1]).json() == []
        assert client.get("/collaborations/pending", headers=member[1]).json() == []
        with pytest.raises(httpx.ReadTimeout):
            next(updates)
    with database[1].connect() as connection:
        for table in ("projects", "collaboration_requests", "notifications"):
            assert connection.execute(text(f"SELECT count(*) FROM {table}")).scalar_one() == 0


def test_revocation_invalidates_members_calendar_and_roster(client, account, project, accept):
    owner, member = account("Owner"), account("Member")
    item = project(owner, invitee_ids=[member[0]])
    membership = accept(member)
    with stream(client, "/events/projects", member[1]) as updates:
        assert client.post(f"/collaborations/{membership}/remove", headers=owner[1]).status_code == 204
        assert sorted([next(updates), next(updates)], key=lambda event: event[0]) == [
            ("invitations.changed", {}), ("projects.changed", {}),
        ]
        assert client.get("/projects/", headers=member[1]).json() == []
        assert client.get(f"/projects/{item['id']}/team", headers=member[1]).status_code == 404
