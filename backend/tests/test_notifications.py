from sqlalchemy import text


def test_notifications_are_private_and_survive_project_deletion(client, account, project, accept):
    owner, member, pending = account("Owner"), account("Member"), account("Pending")
    item = project(owner, invitee_ids=[member[0], pending[0]])
    pid = item["id"]
    accept(member)
    path = f"/projects/{pid}"
    assert client.put(path, headers=owner[1], json={"start_date": "2040-03-02"}).status_code == 200
    notices = client.get("/notifications", headers=member[1]).json()["items"]
    schedule_notice = next(row for row in notices if row["type"] == "project_schedule_changed")
    assert client.put(path, headers=owner[1], json={"title": "Final title"}).status_code == 200
    detail_path = f"/notifications/{schedule_notice['id']}"
    detail = client.get(detail_path, headers=member[1]).json()
    assert detail["schedule"]["project_title"] == item["title"]
    assert detail["schedule"]["field"] == "start_date"
    assert detail["schedule"]["previous_date"] == item["start_date"]
    assert detail["schedule"]["new_date"] == "2040-03-02"
    assert client.get(detail_path, headers=owner[1]).status_code == 404
    assert client.patch(detail_path, headers=owner[1], json={"is_read": True}).status_code == 404
    assert client.patch(detail_path, headers=member[1], json={"is_read": False}).status_code == 422
    assert client.get("/notifications/unread-count", headers=member[1]).json() == {"unread_count": 1}
    for _ in range(2):
        assert client.patch(detail_path, headers=member[1], json={"is_read": True}).json() == {"is_read": True}
    assert client.get("/notifications/unread-count", headers=member[1]).json() == {"unread_count": 0}
    assert client.get("/notifications/unread-count", headers=owner[1]).json() == {"unread_count": 2}
    assert client.delete(path, headers=owner[1]).status_code == 204
    inbox = client.get("/notifications", headers=member[1]).json()["items"]
    deleted = next(row for row in inbox if row["type"] == "project_deleted")
    assert deleted["project_title"] == "Final title" and deleted["is_read"] is False
    assert "Final title" in deleted["summary"]
    assert client.get(f"/notifications/{deleted['id']}", headers=member[1]).json()["result"] == "deleted"
    invite = next(row for row in inbox if row["type"] == "project_invitation")
    result = client.get(f"/notifications/{invite['id']}", headers=member[1]).json()
    assert result["project_title"] == item["title"] and result["request"] is None
    assert [row["type"] for row in client.get("/notifications", headers=pending[1]).json()["items"]] == [
        "project_invitation",
    ]


def test_inbox_cursor_breaks_timestamp_ties_and_count_spans_pages(client, account, database):
    member = account("Member")
    with database[1].begin() as connection:
        ids = connection.execute(text("""
            INSERT INTO notifications (user_id, type, info, created_at)
            VALUES (:id, 'project_deleted', 'Synthetic', '2040-03-01 00:00:00+00'),
                   (:id, 'project_deleted', 'Synthetic', '2040-03-01 00:00:00+00'),
                   (:id, 'project_deleted', 'Synthetic', '2040-03-01 00:00:00+00')
            RETURNING id
        """), {"id": member[0]}).scalars().all()
    first = client.get("/notifications", params={"limit": 2}, headers=member[1]).json()
    second = client.get("/notifications", params={"limit": 2, "cursor": first["next_cursor"]},
                        headers=member[1]).json()
    assert [row["id"] for row in first["items"] + second["items"]] == ids[::-1]
    assert second["next_cursor"] is None
    assert client.get("/notifications/unread-count", headers=member[1]).json() == {"unread_count": 3}
    assert client.get("/notifications", params={"cursor": "invalid"}, headers=member[1]).status_code == 422
    assert client.get("/notifications", params={"limit": 101}, headers=member[1]).status_code == 422
