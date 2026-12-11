from copy import deepcopy
from pathlib import Path
import sys

import pytest

sys.path.insert(0, str(Path(__file__).parents[2]))
from scripts.seed_demo import ACCOUNTS, SeedError, seed


class DemoApi:
    def __init__(self):
        self.users = {}
        self.projects = {}
        self.invitations = {}
        self.next_user = 1
        self.next_project = 1
        self.next_invitation = 1

    def request(self, method, path, body=None, token=None):
        if path == "/auth/login":
            user = self.users.get(body["email"])
            if not user or user["password"] != body["password"]:
                raise self.error(401, path)
            return {"access_token": user["token"]}

        if path == "/users/signup":
            if body["email"] in self.users:
                raise self.error(400, path)
            user_id = self.next_user
            self.next_user += 1
            user = {
                "id": user_id, "email": body["email"], "name": body["name"],
                "department": body["department"], "position": body["position"],
                "token": f"token-{user_id}", "password": body["password"],
            }
            self.users[user["email"]] = user
            return {key: value for key, value in user.items() if key not in {"token", "password"}}

        user = next((row for row in self.users.values() if row["token"] == token), None)
        if user is None:
            raise AssertionError("Unexpected API token")
        if path == "/users/me":
            return {key: value for key, value in user.items() if key not in {"token", "password"}}
        if path == "/projects/" and method == "GET":
            return [deepcopy(row) for row in self.projects.values()
                    if row["leader_id"] == user["id"] or user["id"] in row["accepted"]]
        if path == "/projects/" and method == "POST":
            project_id = self.next_project
            self.next_project += 1
            invitee_ids = body.get("invitee_ids", [])
            project = {
                "id": project_id, "leader_id": user["id"], "title": body["title"],
                "description": body["description"], "start_date": body["start_date"],
                "due_date": body["due_date"], "is_completed": False,
                "project_type": "team" if invitee_ids else "personal", "accepted": set(),
            }
            self.projects[project_id] = project
            for invitee_id in invitee_ids:
                self.invitations[self.next_invitation] = {
                    "id": self.next_invitation, "project_id": project_id,
                    "user_id": invitee_id, "status": "pending",
                }
                self.next_invitation += 1
            return deepcopy({key: value for key, value in project.items() if key != "accepted"})
        if path.startswith("/collaborations/project/"):
            project_id = int(path.rsplit("/", 1)[1])
            return [deepcopy(row) for row in self.invitations.values() if row["project_id"] == project_id]
        if path.startswith("/collaborations/") and path.endswith("/respond"):
            invitation_id = int(path.split("/")[2])
            invitation = self.invitations[invitation_id]
            assert invitation["user_id"] == user["id"] and body == {"status": "accepted"}
            invitation["status"] = "accepted"
            self.projects[invitation["project_id"]]["accepted"].add(user["id"])
            return None
        if path.startswith("/projects/") and path.endswith("/team"):
            project_id = int(path.split("/")[2])
            accepted = self.projects[project_id]["accepted"]
            return {"members": [
                {key: row[key] for key in ("id", "name", "department", "position")}
                for row in self.users.values() if row["id"] in accepted
            ]}
        if path.startswith("/projects/") and method == "PUT":
            project_id = int(path.rsplit("/", 1)[1])
            project = self.projects[project_id]
            assert project["leader_id"] == user["id"]
            project["is_completed"] = True
            return deepcopy({key: value for key, value in project.items() if key != "accepted"})
        raise AssertionError(f"Unexpected API request: {method} {path}")

    @staticmethod
    def error(status, path):
        from scripts.seed_demo import ApiError
        return ApiError(status, path)


def passwords():
    return {account.email: "synthetic-only-password" for account in ACCOUNTS}


def test_seed_creates_accounts_projects_and_accepted_team_memberships():
    api = DemoApi()
    result = seed(api, passwords())

    assert result == {
        "created_accounts": 5, "reused_accounts": 0,
        "created_projects": 15, "reused_projects": 0, "total_projects": 15,
        "completed_projects": 3, "team_projects": 8, "personal_projects": 7,
        "accepted_participant_links": 13,
    }
    assert len(api.users) == 5
    assert len(api.projects) == 15
    assert all(row["status"] == "accepted" for row in api.invitations.values())


def test_seed_is_idempotent_and_reuses_all_existing_records():
    api = DemoApi()
    first = seed(api, passwords())
    original_users = deepcopy(api.users)
    original_projects = deepcopy(api.projects)
    original_invitations = deepcopy(api.invitations)

    second = seed(api, passwords())

    assert first["created_accounts"] == 5 and first["created_projects"] == 15
    assert second["created_accounts"] == 0 and second["reused_accounts"] == 5
    assert second["created_projects"] == 0 and second["reused_projects"] == 15
    assert api.users == original_users
    assert api.projects == original_projects
    assert api.invitations == original_invitations


def test_seed_stops_without_overwriting_an_existing_account():
    api = DemoApi()
    account = ACCOUNTS[0]
    api.users[account.email] = {
        "id": 91, "email": account.email, "name": "Existing owner", "department": "Dev",
        "position": "manager", "token": "existing-token", "password": "synthetic-only-password",
    }
    before = deepcopy(api.users)

    with pytest.raises(SeedError, match="does not match the approved demo identity"):
        seed(api, passwords())

    assert api.users == before
    assert not api.projects


def test_reset_rejects_database_password(monkeypatch):
    from secrets import token_urlsafe
    from sqlalchemy.engine import URL
    from scripts import reset_demo

    url = URL.create("postgresql", password=token_urlsafe())
    monkeypatch.setenv("DEMO_PASSWORD", url.password)
    with pytest.raises(reset_demo.ResetError, match="separate"):
        reset_demo.demo_password(url)


def test_demo_reset(database, monkeypatch, client):
    from secrets import token_hex
    from datetime import date
    from sqlalchemy.orm import Session
    from scripts import reset_demo

    url, engine = database
    monkeypatch.setenv("DATABASE_URL", str(url))
    from app.models import CollaborationRequest, Notification, Project, User

    today = date(2030, 1, 1)
    password = token_hex(2)
    with Session(engine) as db, db.begin():
        admin = User(email="dingtti@gmail.com", name="Admin", department="Dev",
                     password_hash="unchanged", position="manager", is_super_admin=True)
        db.add(Project(leader=admin, title="Keep"))
    with Session(engine) as db, db.begin():
        preview = reset_demo.reset(db, today)
        assert preview["demo_ids"] == "0,0,0,0,0"
        assert db.query(User).count() == 1
        result = reset_demo.reset(db, today, password, preview["demo_ids"])
        ids = result["restored_ids"]
    with Session(engine) as db, db.begin():
        user = db.get(User, 2)
        user.position = "employee"
        user.password_hash = "changed"
    with Session(engine) as db, db.begin():
        result = reset_demo.reset(db, today, password, ids)
        assert result["remove"]["projects"] == 15
        assert result["remove"]["notifications"] == 26
        assert result["remove"]["collaboration_requests"] == 13
        assert db.query(User).count() == 6
        assert db.get(User, 1).password_hash == "unchanged"
        assert db.query(Project).filter_by(leader_id=1).one().title == "Keep"
        assert db.query(Project).count() == 16
        assert db.query(Project).filter_by(is_completed=True).count() == 3
        assert db.query(Project).filter_by(due_date=today).count() == 2
        assert db.query(CollaborationRequest).filter_by(status="accepted").count() == 13
        assert db.query(Notification).count() == 26
        first = db.query(Project).filter_by(leader_id=2).first().id
    for index, account in enumerate(ACCOUNTS):
        login = client.post("/auth/login", json={"email": account.email, "password": password})
        assert login.status_code == 200
        profile = client.get("/users/me", headers={"Authorization": "Bearer " + login.json()["access_token"]}).json()
        assert profile["position"] == ("employee" if index else "manager")
        assert not profile.get("is_super_admin")
    with pytest.raises(reset_demo.ResetError, match="ID list"), Session(engine) as db, db.begin():
        reset_demo.reset(db, today, password, preview["demo_ids"])
    with monkeypatch.context() as patch:
        def fail(_):
            raise ValueError("injected failure")
        patch.setattr(reset_demo, "projects_for", fail)
        with pytest.raises(ValueError, match="injected"), Session(engine) as db, db.begin():
            reset_demo.reset(db, today, password, ids)
    with Session(engine) as db, db.begin():
        assert db.get(Project, first)
        db.query(User).filter_by(id=6).delete()
    with Session(engine) as db, db.begin():
        assert reset_demo.reset(db, today, password, ids)["restored_ids"] == ids
        first = db.query(Project).filter_by(leader_id=2).first().id
        db.add(Notification(project_id=first, user_id=1, type="test", info="Keep"))
    with pytest.raises(reset_demo.ResetError, match="notification"), Session(engine) as db, db.begin():
        reset_demo.reset(db, today, password, ids)


def test_vancouver_calendar():
    from datetime import datetime, timezone
    from scripts.seed_demo import VANCOUVER, projects_for

    for month, hour in ((1, 12), (7, 11)):
        local = datetime(2031, month, 1, hour, tzinfo=timezone.utc).astimezone(VANCOUVER)
        assert local.hour == 4
        items = projects_for(local.date())
        assert all(item.start_date <= item.due_date for item in items)
        assert all(item.due_date < local.date().isoformat() for item in items if item.completed)
        assert any(item.start_date == item.due_date == local.date().isoformat() for item in items)
