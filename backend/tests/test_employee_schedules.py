from sqlalchemy import text


def test_schedule_projection_changes_with_membership(client, account, project, accept):
    owner = account("Owner", department="Design")
    same = account("Same", "manager", "Design")
    cross = account("Cross", "manager", "Dev")
    member = account("Member", department="Dev")
    other = account("Other", "manager", "HR")
    item = project(owner, title="Boundary", start_date="2040-02-29", due_date="2040-03-01",
                   description="Private detail", invitee_ids=[member[0]], personal_color="#Aa0011")
    pid = item["id"]
    request = {"project_id": pid, "requested_due_date": "2040-03-10", "reason": "Private reason"}
    assert client.post("/deadline-extensions/", headers=owner[1], json=request).status_code == 201
    path = f"/users/{owner[0]}/schedule?month=2040-03"
    summary = {"title": "Boundary", "start_date": "2040-02-29", "due_date": "2040-03-10"}
    detail = summary | {"description": "Private detail", "deadline_extensions": [
        {"requested_due_date": "2040-03-10", "status": "applied", "reason": "Private reason"},
    ]}
    assert client.get(path, headers=member[1]).status_code == 403
    assert client.get(path, headers=same[1]).json() == [detail]
    assert client.get(path, headers=cross[1]).json() == [summary]
    membership = accept(member)
    assert client.get(path, headers=cross[1]).json() == [detail]
    assert client.get(path, headers=other[1]).json() == [summary]
    assert client.get(f"/users/{member[0]}/schedule?month=2040-03", headers=cross[1]).json() == [detail]
    assert client.put(f"/projects/{pid}", headers=cross[1], json={"title": "Denied"}).status_code == 403
    assert client.delete(f"/projects/{pid}", headers=cross[1]).status_code == 403
    assert client.post(f"/collaborations/{membership}/remove", headers=owner[1]).status_code == 204
    assert client.get(path, headers=cross[1]).json() == [summary]
    assert client.get(path, headers=same[1]).json() == [detail]


def test_manager_can_read_own_and_other_manager_schedule(client, account, project, database):
    manager, other = account("Manager", "manager"), account("Other", "manager")
    own = project(manager, title="Own")
    project(other, title="Other")
    project(manager, title="Missing", start_date=None)
    broken = project(manager, title="Reversed")
    with database[1].begin() as connection:
        connection.execute(text("UPDATE projects SET start_date='2040-03-31' WHERE id=:id"),
                           {"id": broken["id"]})
    own_path = f"/users/{manager[0]}/schedule"
    own_result = client.get(own_path, params={"month": "2040-03"}, headers=manager[1])
    assert own_result.json() == [{
        "title": own["title"], "start_date": own["start_date"], "due_date": own["due_date"],
        "description": None, "deadline_extensions": [],
    }]
    assert own_result.headers["cache-control"] == "no-store"
    assert client.get(f"/users/{other[0]}/schedule?month=2040-03",
                      headers=manager[1]).json()[0]["title"] == "Other"
    assert client.get(own_path, params={"month": "2040-04"}, headers=manager[1]).json() == []
    assert client.get(own_path, params={"month": "0000-03"}, headers=manager[1]).status_code == 422
    assert client.get("/users/99999/schedule?month=2040-03", headers=manager[1]).status_code == 404
    assert client.get("/users/2147483648/schedule?month=2040-03", headers=manager[1]).status_code == 422
