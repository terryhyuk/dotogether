from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest


def test_invitation_history_and_reinvitation(client, account, project, accept):
    owner, member, outsider = account("Owner"), account("Member", department="Design"), account("Outsider")
    personal = project(owner)
    item = project(owner, invitee_ids=[member[0]])
    pid = item["id"]
    invite = {"project_id": pid, "invitee_ids": [member[0]]}
    path = "/collaborations/invite"
    assert client.post(path, headers=owner[1], json=invite | {"project_id": personal["id"]}).status_code == 409
    assert client.post(path, headers=outsider[1], json=invite).status_code == 404
    assert client.post(path, headers=owner[1], json=invite).status_code == 409
    [pending] = client.get("/collaborations/pending", headers=member[1]).json()
    response_path = f"/collaborations/{pending['id']}/respond"
    assert client.post(response_path, headers=outsider[1], json={"status": "accepted"}).status_code == 404
    assert client.post(response_path, headers=member[1], json={"status": "rejected"}).status_code == 204
    assert client.post(path, headers=owner[1], json=invite).status_code == 204
    [pending] = client.get("/collaborations/pending", headers=member[1]).json()
    cancel = f"/collaborations/{pending['id']}/cancel"
    assert client.post(cancel, headers=member[1]).status_code == 404
    assert client.post(cancel, headers=owner[1]).status_code == 204
    assert client.post(path, headers=owner[1], json=invite).status_code == 204
    accept(member)
    assert client.post(path, headers=owner[1], json=invite).status_code == 409

    history_path = f"/collaborations/project/{pid}"
    assert client.get(history_path, headers=member[1]).status_code == 404
    assert [row["status"] for row in client.get(history_path, headers=owner[1]).json()] == [
        "accepted", "cancelled", "rejected",
    ]
    roster = client.get(f"/projects/{pid}/team", headers=member[1]).json()
    assert set(roster) == {"leader", "members"}
    assert roster["leader"]["id"] == owner[0]
    assert roster["members"] == [{"id": member[0], "name": "Member", "position": "employee",
                                  "department": "Design"}]
    assert client.get(f"/projects/{pid}/team", headers=outsider[1]).status_code == 404


@pytest.mark.parametrize("action,status", [("remove", "removed"), ("leave", "withdrawn")])
def test_membership_revocation_keeps_team_and_withdraws_requests(client, account, project, accept, action, status):
    owner, member = account("Owner", "manager"), account("Member")
    item = project(owner, invitee_ids=[member[0]])
    membership = accept(member)
    pid = item["id"]
    leave = f"/collaborations/project/{pid}/leave"
    assert client.post(leave, headers=owner[1]).status_code == 409
    assert client.post(f"/collaborations/{membership}/remove", headers=member[1]).status_code == 404
    assert client.post("/deadline-extensions/", headers=member[1], json={
        "project_id": pid, "requested_due_date": "2040-03-12", "reason": "Review",
    }).status_code == 201

    path, actor = (f"/collaborations/{membership}/remove", owner) if action == "remove" else (leave, member)
    assert client.post(path, headers=actor[1]).status_code == 204
    assert client.get("/projects/", headers=member[1]).json() == []
    assert client.get(f"/projects/{pid}/team", headers=member[1]).status_code == 404
    assert client.get(f"/deadline-extensions/project/{pid}", headers=member[1]).status_code == 404
    assert client.get(f"/deadline-extensions/project/{pid}", headers=owner[1]).json()[0]["status"] == "withdrawn"
    assert client.get(f"/collaborations/project/{pid}", headers=owner[1]).json()[0]["status"] == status
    assert client.get("/projects/", headers=owner[1]).json()[0]["project_type"] == "team"


def test_completed_team_restricts_membership_changes(client, account, project, accept):
    owner, member, invitee = account("Owner"), account("Member"), account("Invitee")
    item = project(owner, invitee_ids=[member[0], invitee[0]])
    accepted = accept(member)
    pending = client.get("/collaborations/pending", headers=invitee[1]).json()[0]["id"]
    pid = item["id"]
    assert client.put(f"/projects/{pid}", headers=owner[1], json={"is_completed": True}).status_code == 200
    assert client.get("/collaborations/pending", headers=invitee[1]).json() == []
    assert client.get(f"/projects/{pid}/team", headers=member[1]).status_code == 200
    assert client.post(f"/collaborations/{pending}/respond", headers=invitee[1],
                       json={"status": "accepted"}).status_code == 409
    assert client.post(f"/collaborations/{pending}/cancel", headers=owner[1]).status_code == 409
    assert client.post(f"/collaborations/{accepted}/remove", headers=owner[1]).status_code == 409
    assert client.post(f"/collaborations/project/{pid}/leave", headers=member[1]).status_code == 409


def test_cancellation_races_acceptance(client, account, project):
    owner, member = account("Owner"), account("Member")
    item = project(owner, invitee_ids=[member[0]])
    [pending] = client.get("/collaborations/pending", headers=member[1]).json()
    path = f"/collaborations/{pending['id']}"
    ready = Barrier(2)

    def send(operation, headers, **kwargs):
        ready.wait(timeout=5)
        return client.post(f"{path}/{operation}", headers=headers, **kwargs).status_code

    with ThreadPoolExecutor(max_workers=2) as executor:
        cancel = executor.submit(send, "cancel", owner[1])
        accept = executor.submit(send, "respond", member[1], json={"status": "accepted"})
        assert sorted([cancel.result(timeout=10), accept.result(timeout=10)]) == [204, 409]
    [row] = client.get(f"/collaborations/project/{item['id']}", headers=owner[1]).json()
    assert row["status"] == ("cancelled" if cancel.result() == 204 else "accepted")
    owner_notices = client.get("/notifications", headers=owner[1]).json()["items"]
    assert [notice["type"] for notice in owner_notices] == (
        ["project_invitation_accepted"] if accept.result() == 204 else []
    )
