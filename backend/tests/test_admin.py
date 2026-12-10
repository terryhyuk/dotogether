from pathlib import Path

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError


PASSWORD = "fixture-password"


@pytest.fixture
def super_admin(account, database):
    user = account("Operator")
    with database[1].begin() as connection:
        connection.execute(text("UPDATE users SET is_super_admin = true WHERE id = :id"), {"id": user[0]})
    return user


def preview(client, authority, **selection):
    result = client.post("/admin/deletion-preview", headers=authority[1], json=selection)
    assert result.status_code == 200, result.text
    return result.json()


def confirm(client, authority, plan, **selection):
    payload = {"confirmation": plan["confirmation"], "password": PASSWORD} | selection
    return client.post("/admin/deletions", headers=authority[1], json=payload)


def test_migration_preserves_legacy_identity_and_limits_admins(database):
    migration = Path(__file__).parents[1] / "migrations/004_dot34_super_admin.sql"
    engine = database[1]
    with engine.begin() as db:
        db.exec_driver_sql("CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT UNIQUE, password_hash TEXT)")
        db.exec_driver_sql("INSERT INTO users(email, password_hash) VALUES ('operator@example.test', 'fixture-hash'), ('staff@example.test', 'unchanged')")
    with engine.connect() as db:
        db.exec_driver_sql(migration.read_text())
        assert db.exec_driver_sql("SELECT id, email, password_hash, is_super_admin FROM users ORDER BY id").all() == [
            (1, "operator@example.test", "fixture-hash", False), (2, "staff@example.test", "unchanged", False),
        ]
        assert db.exec_driver_sql("SELECT count(*) FROM admin_deletion_audit").scalar_one() == 0
    with engine.begin() as db:
        db.exec_driver_sql("UPDATE users SET is_super_admin = true WHERE id = 1")
    with pytest.raises(IntegrityError), engine.begin() as db:
        db.exec_driver_sql("UPDATE users SET is_super_admin = true WHERE id = 2")


def test_admin_access_signup_and_existing_email_login(client, account, super_admin, project):
    employee = account("Worker")
    manager = account("Lead", "manager")
    personal = project(employee)
    team = project(manager, invitee_ids=[employee[0]])
    assert client.get("/users/me", headers=super_admin[1]).json()["is_super_admin"] is True
    login = client.post("/auth/login", json={"email": "operator@example.test", "password": PASSWORD})
    assert login.status_code == 200
    assert client.get("/admin/users", headers={"Authorization": "Bearer " + login.json()["access_token"]}).status_code == 200
    rows = client.get("/admin/projects", headers=super_admin[1]).json()["items"]
    assert {row["id"]: row["project_type"] for row in rows} == {personal["id"]: "personal", team["id"]: "team"}
    first = client.get("/admin/users?limit=1", headers=super_admin[1]).json()
    assert first["items"][0]["id"] == super_admin[0]
    second = client.get(f'/admin/users?after={first["next_after"]}', headers=super_admin[1]).json()
    assert [row["id"] for row in second["items"]] == [employee[0], manager[0]]
    assert "password_hash" not in str(first) + str(second)
    for headers, expected in [({}, 401), (employee[1], 403), (manager[1], 403)]:
        for path in ("users", "projects"):
            assert client.get(f"/admin/{path}", headers=headers).status_code == expected
        assert client.post("/admin/deletion-preview", headers=headers, json={"user_ids": [employee[0]]}).status_code == expected
        assert client.post("/admin/deletions", headers=headers, json={
            "project_ids": [personal["id"]], "confirmation": "invalid", "password": "invalid",
        }).status_code == expected
    payload = {"name": "Untrusted", "email": "operator-another@example.test", "password": PASSWORD,
               "department": "Dev", "position": "manager", "is_super_admin": True}
    assert client.post("/users/signup", json=payload).status_code == 422


def test_delete_requires_current_preview_and_protects_admin(client, account, super_admin, project):
    user = account("Target")
    target = project(user)
    p = target["id"]
    assert client.post("/admin/deletion-preview", headers=super_admin[1], json={"user_ids": [user[0]]}).status_code == 409
    assert client.post("/admin/deletion-preview", headers=super_admin[1], json={
        "user_ids": [super_admin[0], user[0]], "project_ids": [p],
    }).status_code == 409
    plan = preview(client, super_admin, project_ids=[p])
    assert client.get("/admin/users", headers={"Authorization": "Bearer " + plan["confirmation"]}).status_code == 401
    assert confirm(client, super_admin, plan, project_ids=[p], password="wrong").status_code == 403
    assert confirm(client, super_admin, plan, project_ids=[p], confirmation="invalid").status_code == 409
    malformed = confirm(client, super_admin, plan, project_ids=[p], password=["private-sentinel"])
    assert malformed.status_code == 422 and "private-sentinel" not in malformed.text
    assert client.put(f"/projects/{p}", headers=user[1], json={"title": "Changed"}).status_code == 200
    assert confirm(client, super_admin, plan, project_ids=[p]).status_code == 409
    assert confirm(client, super_admin, plan, user_ids=[super_admin[0]], project_ids=[p]).status_code == 409
    refreshed = preview(client, super_admin, project_ids=[p])
    assert confirm(client, super_admin, refreshed, project_ids=[p]).json() == {"deleted_projects": 1, "deleted_users": 0}
    assert client.get("/users/me", headers=super_admin[1]).status_code == 200


def test_bulk_delete_audits_and_preserves_unrelated_projects(client, account, super_admin, project, accept, database):
    target = account("Target")
    survivor = account("Survivor")
    shared = project(target, invitee_ids=[survivor[0]])
    accept(survivor)
    personal = project(target)
    unrelated = project(survivor)
    ids = [shared["id"], personal["id"]]
    plan = preview(client, super_admin, user_ids=[target[0]], project_ids=ids)
    assert plan["counts"]["memberships"] == 1
    assert confirm(client, super_admin, plan, user_ids=[target[0]], project_ids=ids).json() == {
        "deleted_projects": 2, "deleted_users": 1,
    }
    assert client.get("/users/me", headers=target[1]).status_code == 401
    assert [row["id"] for row in client.get("/projects/", headers=survivor[1]).json()] == [unrelated["id"]]
    notices = client.get("/notifications", headers=survivor[1]).json()["items"]
    assert any(row["type"] == "project_deleted" for row in notices)
    with database[1].connect() as db:
        actor, impact = db.execute(text("SELECT actor_user_id, impact FROM admin_deletion_audit")).one()
        assert actor == super_admin[0] and impact["project_ids"] == ids and impact["user_ids"] == [target[0]]
        assert PASSWORD not in str(impact) and "confirmation" not in impact


def test_deletion_rolls_back_if_audit_fails(client, account, super_admin, project, database):
    user = account("Owner")
    p = project(user)["id"]
    plan = preview(client, super_admin, project_ids=[p])
    with database[1].begin() as db:
        db.exec_driver_sql("ALTER TABLE admin_deletion_audit ADD CONSTRAINT deny_audit CHECK (false)")
    assert confirm(client, super_admin, plan, project_ids=[p]).status_code == 500
    assert client.get("/projects/", headers=user[1]).json()[0]["id"] == p
