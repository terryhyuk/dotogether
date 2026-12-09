from datetime import UTC, datetime, timedelta

import pytest


def test_crud_uses_authenticated_owner_and_shared_record(client, account, project, accept):
    owner, member, outsider = account("Owner"), account("Member", "manager"), account("Outsider")
    personal = project(owner, leader_id=outsider[0])
    team = project(owner, invitee_ids=[member[0]], description="initial")
    assert personal["project_type"] == "personal" and team["project_type"] == "team"
    assert personal["leader_id"] == owner[0] and personal["is_owner"] is True
    assert client.get("/projects/", headers=member[1]).json() == []
    accept(member)
    [shared] = client.get("/projects/", headers=member[1]).json()
    assert shared["id"] == team["id"] and shared["is_owner"] is False and shared["can_leave_project"]
    assert client.get("/projects/", headers=outsider[1]).json() == []

    path = f"/projects/{team['id']}"
    for user in (member, outsider):
        assert client.put(path, headers=user[1], json={"is_completed": True}).status_code == 403
        assert client.delete(path, headers=user[1]).status_code == 403
    saved = client.get("/projects/", headers=member[1]).json()[0]
    assert saved["description"] == "initial" and saved["is_completed"] is False
    edited = client.put(path, headers=owner[1], json={"description": None, "title": "Updated"})
    assert edited.status_code == 200 and edited.json()["description"] is None
    assert edited.json()["start_date"] == team["start_date"]
    assert client.get("/projects/", headers=member[1]).json()[0]["title"] == "Updated"
    assert client.delete(path, headers=owner[1]).status_code == 204
    assert client.get("/projects/", headers=member[1]).json() == []
    assert client.delete(path, headers=owner[1]).status_code == 404
    assert client.delete(f"/projects/{personal['id']}", headers=owner[1]).status_code == 204


def test_completion_closes_requests_and_preserves_reads(client, account, project, accept):
    owner, participant = account("Owner", "manager"), account("Participant")
    item = project(owner, invitee_ids=[participant[0]])
    accept(participant)
    pid = item["id"]
    extension = client.post("/deadline-extensions/", headers=participant[1], json={
        "project_id": pid, "requested_due_date": "2040-03-11", "reason": "Review",
    })
    assert extension.status_code == 201
    path = f"/projects/{pid}"
    result = client.put(path, headers=owner[1], json={"is_completed": True})
    assert result.status_code == 200 and result.json()["is_completed"] is True
    assert result.json()["due_date"] == item["start_date"]
    [history] = client.get(f"/deadline-extensions/project/{pid}", headers=participant[1]).json()
    assert history["status"] == "closed"
    assert client.get("/projects/", headers=participant[1]).json()[0]["is_completed"] is True
    assert client.put(path, headers=owner[1], json={"title": "Changed"}).status_code == 409
    assert client.put(path, headers=owner[1], json={"is_completed": False}).status_code == 422
    assert client.delete(path, headers=owner[1]).status_code == 204


def test_completion_after_deadline_and_legacy_missing_date(client, account, project):
    owner = account("Owner")
    today = datetime.now(UTC).date()
    for item in (
        project(owner, start_date=str(today - timedelta(days=2)), due_date=str(today - timedelta(days=1))),
        project(owner, start_date=None, due_date=None),
    ):
        result = client.put(f"/projects/{item['id']}", headers=owner[1], json={"is_completed": True})
        assert result.status_code == 200 and result.json()["due_date"] == item["due_date"]


def test_reschedule_and_reject_invalid_project_updates(client, account, project):
    owner = account("Owner")
    item = project(owner, due_date="2040-03-01")
    path = f"/projects/{item['id']}"
    move = {"start_date": "2040-03-02", "due_date": "2040-03-02", "original_date": "2040-03-01"}
    result = client.put(path, headers=owner[1], json=move)
    assert result.status_code == 200
    assert result.json()["start_date"] == result.json()["due_date"] == move["start_date"]
    assert client.put(path, headers=owner[1], json=move).status_code == 409
    for invalid in ({"title": "Mixed", "is_completed": True}, {"due_date": "2040-03-06"},
                    {"is_completed": True, "completion_timezone": "Invalid/Zone"}, {"start_date": "2040-03-03"}):
        response = client.put(path, headers=owner[1], json=invalid)
        assert response.status_code == 422, response.text
    assert client.post("/projects/", headers=owner[1], json={
        "title": "Bad range", "start_date": "2040-03-02", "due_date": "2040-03-01",
    }).status_code == 422
    assert client.get(f"/deadline-extensions/project/{item['id']}", headers=owner[1]).json() == []
    [saved] = client.get("/projects/", headers=owner[1]).json()
    assert saved["is_completed"] is False and saved["due_date"] == move["due_date"]


@pytest.mark.parametrize("completion_clock", ["2040-03-05T02:00:00+00:00"], indirect=True)
def test_completion_uses_server_clock_in_requested_timezone(client, account, project):
    owner = account("Owner")
    for timezone, expected in (("America/Vancouver", "2040-03-04"), (None, "2040-03-05")):
        item = project(owner)
        payload = {"is_completed": True}
        if timezone is not None:
            payload["completion_timezone"] = timezone
        response = client.put(f"/projects/{item['id']}", headers=owner[1], json=payload)
        assert response.status_code == 200
        assert response.json()["due_date"] == expected
