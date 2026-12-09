from pathlib import Path

import pytest
from sqlalchemy import inspect, text
from sqlalchemy.exc import IntegrityError


@pytest.mark.parametrize("invalid", ["self", "duplicate", "unknown"])
def test_create_project_with_invalid_invite_rolls_back(client, account, database, invalid):
    owner, member = account("Owner"), account("Member")
    bad_invitee = {"self": owner[0], "duplicate": member[0], "unknown": 99999}[invalid]
    response = client.post("/projects/", headers=owner[1], json={
        "title": "Invalid batch", "invitee_ids": [member[0], bad_invitee], "personal_color": "#123456",
    })
    assert response.status_code == 422
    with database[1].connect() as connection:
        for table in ("projects", "collaboration_requests", "project_preferences", "notifications"):
            assert connection.execute(text(f"SELECT count(*) FROM {table}")).scalar_one() == 0


def test_postgresql_constraints_and_delete_relationships(client, account, project, accept, database):
    owner, member = account("Owner"), account("Member")
    item = project(owner, invitee_ids=[member[0]], personal_color="#ABCDEF")
    pid = item["id"]
    membership = accept(member)
    response = client.post("/deadline-extensions/", headers=member[1], json={
        "project_id": pid, "requested_due_date": "2040-03-12", "reason": "Synthetic history",
    })
    assert response.status_code == 201
    extension = response.json()["id"]
    engine = database[1]
    parameters = {"owner": owner[0], "member": member[0], "project": pid,
                  "membership": membership, "extension": extension}
    for query, constraint in (
        ("INSERT INTO project_preferences VALUES (:owner, :project, '#ABCDEF')", "project_preferences_pkey"),
        ("INSERT INTO project_preferences VALUES (:member, :project, '#abcdef')", "project_preferences_color_check"),
        ("INSERT INTO project_preferences VALUES (:member, 99999, '#ABCDEF')", "project_preferences_project_id_fkey"),
        ("""INSERT INTO notifications (user_id, type, info, collaboration_request_id, deadline_extension_id)
            VALUES (:owner, 'synthetic', 'Synthetic', :membership, :extension)""", "notifications_one_request_check"),
    ):
        with pytest.raises(IntegrityError) as error, engine.begin() as connection:
            connection.execute(text(query), parameters)
        assert error.value.orig.diag.constraint_name == constraint
    with engine.begin() as connection:
        connection.execute(text("""
            INSERT INTO notifications (user_id, project_id, type, info, deadline_extension_id)
            VALUES (:owner, :project, 'synthetic', 'Synthetic', :extension)
        """), parameters)
    assert client.delete(f"/projects/{pid}", headers=owner[1]).status_code == 204
    with engine.connect() as connection:
        for table in ("projects", "collaboration_requests", "deadline_extensions", "project_preferences"):
            assert connection.execute(text(f"SELECT count(*) FROM {table}")).scalar_one() == 0
        surviving = connection.execute(text("""
            SELECT project_id, collaboration_request_id, deadline_extension_id FROM notifications
        """)).all()
        assert surviving and all(row == (None, None, None) for row in surviving)


def test_migrations_upgrade_synthetic_pre_dot20_schema(database):
    _, engine = database
    baseline = Path(__file__).with_name("pre_dot20.sql").read_text()
    migrations = Path(__file__).resolve().parents[1] / "migrations"
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as connection:
        connection.exec_driver_sql(baseline)
        for name in ("001_dot20_schema_update.sql", "002_dot25_notification_links.sql",
                     "003_dot33_project_preferences.sql"):
            connection.exec_driver_sql((migrations / name).read_text())
        assert set(inspect(connection).get_table_names()) == {
            "users", "projects", "collaboration_requests", "deadline_extensions", "notifications",
            "project_preferences",
        }
        assert connection.exec_driver_sql("SELECT position FROM users").scalar_one() == "employee"
        assert connection.exec_driver_sql("SELECT is_completed FROM projects").scalar_one() is False
        assert connection.exec_driver_sql("SELECT count(*) FROM project_preferences").scalar_one() == 0
        connection.exec_driver_sql("INSERT INTO project_preferences VALUES (1, 1, '#ABCDEF')")
        connection.exec_driver_sql((migrations / "003_dot33_project_preferences.sql").read_text())
        assert connection.exec_driver_sql("SELECT color FROM project_preferences").scalar_one() == "#ABCDEF"
        assert {column["name"] for column in inspect(connection).get_columns("notifications")} >= {
            "collaboration_request_id", "deadline_extension_id", "event_data",
        }


def test_dot20_null_legacy_department_aborts_upgrade_without_partial_changes(database):
    _, engine = database
    baseline = Path(__file__).with_name("pre_dot20.sql").read_text()
    migration = Path(__file__).resolve().parents[1] / "migrations" / "001_dot20_schema_update.sql"
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as connection:
        connection.exec_driver_sql(baseline)
        connection.exec_driver_sql("UPDATE users SET department = NULL")
        # The legacy schema permits NULL, but migration 001 currently requires a populated department.
        with pytest.raises(IntegrityError) as error:
            connection.exec_driver_sql(migration.read_text())
        assert error.value.orig.pgcode == "23502"
        assert error.value.orig.diag.column_name == "department"
        connection.exec_driver_sql("ROLLBACK")
        assert "position" not in {column["name"] for column in inspect(connection).get_columns("users")}
        assert "notifications" not in inspect(connection).get_table_names()
        assert connection.exec_driver_sql("SELECT department FROM users").scalar_one() is None
