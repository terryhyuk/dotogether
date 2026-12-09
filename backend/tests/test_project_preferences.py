import pytest


def test_preference_is_private_and_restored_after_reacceptance(client, account, project, accept):
    owner, member, outsider = account("Owner", "manager"), account("Member"), account("Outsider")
    item = project(owner, invitee_ids=[member[0]], personal_color="#ab1234")
    pid = item["id"]
    assert item["personal_color"] == "#AB1234"
    path = f"/projects/{pid}/preference"
    for user in (member, outsider):
        assert client.put(path, headers=user[1], json={"color": "#123456"}).status_code == 404
    membership = accept(member)
    assert client.get("/projects/", headers=member[1]).json()[0]["personal_color"] is None
    assert client.put(path, headers=member[1], json={"color": "#cc1234"}).json() == {"color": "#CC1234"}
    assert client.get("/projects/", headers=owner[1]).json()[0]["personal_color"] == "#AB1234"
    schedule = client.get(f"/users/{owner[0]}/schedule?month=2040-03", headers=owner[1]).json()
    assert set(schedule[0]) == {"title", "start_date", "due_date", "description", "deadline_extensions"}
    assert client.post(f"/collaborations/{membership}/remove", headers=owner[1]).status_code == 204
    assert client.put(path, headers=member[1], json={"color": None}).status_code == 404
    assert client.post("/collaborations/invite", headers=owner[1],
                       json={"project_id": pid, "invitee_ids": [member[0]]}).status_code == 204
    accept(member)
    assert client.get("/projects/", headers=member[1]).json()[0]["personal_color"] == "#CC1234"
    assert client.put(f"/projects/{pid}", headers=owner[1], json={"is_completed": True}).status_code == 200
    assert client.put(path, headers=member[1], json={"color": None}).json() == {"color": None}
    assert client.put(path, headers=member[1], json={"color": None}).json() == {"color": None}
    assert client.get("/projects/", headers=member[1]).json()[0]["personal_color"] is None


@pytest.mark.parametrize("payload", [{}, {"color": "#123"}, {"color": "#123456", "user_id": 999}])
def test_invalid_preferences_leave_saved_color_unchanged(client, account, project, payload):
    owner = account("Owner")
    item = project(owner, personal_color="#abcdef")
    response = client.put(f"/projects/{item['id']}/preference", headers=owner[1], json=payload)
    assert response.status_code == 422
    assert client.get("/projects/", headers=owner[1]).json()[0]["personal_color"] == "#ABCDEF"
