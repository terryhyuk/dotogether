import pytest
from sqlalchemy import text


@pytest.mark.parametrize("kind", ["personal_owner", "manager_team_owner", "employee_team_member"])
def test_direct_deadline_extensions(client, account, project, accept, kind):
    owner = account("Owner", "manager" if kind == "manager_team_owner" else "employee")
    actor = owner
    invitees = []
    if kind != "personal_owner":
        member = account("Member", "manager")
        invitees = [member[0]]
        if kind == "employee_team_member":
            actor = member
    item = project(owner, invitee_ids=invitees)
    if invitees:
        accept(member)
    pid = item["id"]
    [listed] = client.get("/projects/", headers=actor[1]).json()
    assert listed["deadline_extension_mode"] == "direct"
    payload = {"project_id": pid, "requested_due_date": "2040-03-12", "reason": "  Review  "}
    response = client.post("/deadline-extensions/", headers=actor[1], json=payload)
    assert response.status_code == 201
    assert response.json()["status"] == "applied" and response.json()["reason"] == "Review"
    assert client.get(f"/deadline-extensions/project/{pid}", headers=owner[1]).json() == [response.json()]
    assert client.get("/projects/", headers=owner[1]).json()[0]["due_date"] == payload["requested_due_date"]
    if invitees:
        assert client.get("/projects/", headers=member[1]).json()[0]["due_date"] == payload["requested_due_date"]
    else:
        assert client.get("/notifications", headers=owner[1]).json()["items"] == []


def test_manager_team_approval_rejection_and_supersession(client, account, project, accept):
    owner, member, outsider = account("Owner", "manager"), account("Member", "manager"), account("Outsider")
    item = project(owner, invitee_ids=[member[0]])
    accept(member)
    pid = item["id"]
    endpoint = "/deadline-extensions/"
    base = {"project_id": pid, "requested_due_date": "2040-03-13", "reason": "Review"}
    assert client.post(endpoint, headers=outsider[1], json=base).status_code == 404
    for invalid in ({"reason": " "}, {"requested_due_date": item["due_date"]}, {"requested_due_date": "2040-03-08"}):
        assert client.post(endpoint, headers=member[1], json=base | invalid).status_code == 422

    requests = {}
    for day in (11, 12, 13, 14):
        response = client.post(endpoint, headers=member[1], json=base | {"requested_due_date": f"2040-03-{day}"})
        assert response.status_code == 201 and response.json()["status"] == "pending"
        requests[day] = response.json()["id"]
    assert client.post(endpoint, headers=member[1], json=base | {"reason": " Review "}).status_code == 409
    [leader_view] = client.get("/projects/", headers=owner[1]).json()
    [member_view] = client.get("/projects/", headers=member[1]).json()
    assert leader_view["pending_deadline_count"] == 4 and leader_view["can_decide_deadline_requests"]
    assert member_view["pending_deadline_count"] == 0 and member_view["deadline_extension_mode"] == "request"
    reject = f"{endpoint}{requests[11]}"
    assert client.patch(reject, headers=member[1], json={"status": "rejected"}).status_code == 404
    assert client.patch(reject, headers=owner[1], json={"status": "rejected"}).json()["status"] == "rejected"
    assert client.get("/projects/", headers=owner[1]).json()[0]["due_date"] == item["due_date"]
    approve = f"{endpoint}{requests[13]}"
    decision = {"status": "approved", "expected_due_date": item["due_date"]}
    assert client.patch(approve, headers=owner[1],
                        json=decision | {"expected_due_date": "2040-03-09"}).status_code == 409
    assert client.patch(approve, headers=owner[1], json=decision).json()["status"] == "approved"
    assert client.patch(approve, headers=owner[1], json=decision).status_code == 409
    assert client.get("/projects/", headers=owner[1]).json()[0]["due_date"] == base["requested_due_date"]
    assert client.get("/projects/", headers=member[1]).json()[0]["due_date"] == base["requested_due_date"]
    history = client.get(f"/deadline-extensions/project/{pid}", headers=member[1]).json()
    assert [row["status"] for row in history] == ["rejected", "superseded", "approved", "pending"]
    notices = client.get("/notifications", headers=member[1]).json()["items"]
    assert {notice["type"] for notice in notices} == {
        "project_invitation", "deadline_extension_approved", "deadline_extension_rejected",
    }
    owner_notices = client.get("/notifications", headers=owner[1]).json()["items"]
    assert sum(notice["type"] == "project_schedule_changed" for notice in owner_notices) == 1


def test_deadline_eligibility_uses_current_role_and_legacy_dates(client, account, project, accept, database):
    owner, member = account("Owner"), account("Member")
    legacy = project(owner, due_date=None)
    team = project(owner, invitee_ids=[member[0]])
    accept(member)
    payload = {"requested_due_date": "2040-03-13", "reason": "Review"}
    assert client.post("/deadline-extensions/", headers=owner[1],
                       json=payload | {"project_id": legacy["id"]}).status_code == 409
    with database[1].begin() as connection:
        connection.execute(text("UPDATE users SET position='manager' WHERE id=:id"), {"id": owner[0]})
    team_payload = payload | {"project_id": team["id"]}
    response = client.post("/deadline-extensions/", headers=member[1], json=team_payload)
    assert response.status_code == 201 and response.json()["status"] == "pending"
    assert client.put(f"/projects/{team['id']}", headers=owner[1], json={"is_completed": True}).status_code == 200
    assert client.post("/deadline-extensions/", headers=member[1], json=team_payload).status_code == 409
    assert client.patch(f"/deadline-extensions/{response.json()['id']}", headers=owner[1],
                        json={"status": "rejected"}).status_code == 409
