"""Create the reserved DoTogether portfolio dataset through normal APIs only."""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
from getpass import getpass
import json
import sys
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


API_ORIGIN = "https://dotogether-api.onrender.com"


@dataclass(frozen=True)
class Account:
    email: str
    name: str
    department: str
    position: str


@dataclass(frozen=True)
class Project:
    owner: str
    title: str
    description: str
    start_date: str
    due_date: str
    participants: tuple[str, ...] = ()
    completed: bool = False


ACCOUNTS = (
    Account("demo@dotogether.test", "DoTogether Demo", "Dev", "manager"),
    Account("alex.kim@dotogether.test", "Alex Kim", "Dev", "employee"),
    Account("jamie.lee@dotogether.test", "Jamie Lee", "Dev", "employee"),
    Account("sarah.park@dotogether.test", "Sarah Park", "Design", "employee"),
    Account("daniel.choi@dotogether.test", "Daniel Choi", "Design", "employee"),
)

DEMO = ACCOUNTS[0].email
ALEX, JAMIE, SARAH, DANIEL = (account.email for account in ACCOUNTS[1:])

VANCOUVER = ZoneInfo("America/Vancouver")


def projects_for(today: date) -> tuple[Project, ...]:
    def day(offset: int) -> str:
        return (today + timedelta(days=offset)).isoformat()

    return (
        Project(DEMO, "Prepare weekly report", "Summarize delivery progress and highlight decisions for the weekly team review.", day(-3), day(0)),
        Project(DEMO, "Review sprint outcomes", "Capture completed work, open questions, and follow-up items from the latest sprint.", day(-6), day(-4), completed=True),
        Project(DEMO, "Plan next sprint priorities", "Align the remaining engineering work with the release calendar and support schedule.", day(0), day(7)),
        Project(ALEX, "Draft API rollout notes", "Document the service changes and rollout checks for the next backend release.", day(-2), day(1)),
        Project(JAMIE, "Review dependency updates", "Check updated packages for compatibility and summarize any required follow-up.", day(0), day(0)),
        Project(SARAH, "Prepare design critique", "Collect the latest product screens and prepare focused questions for the design review.", day(-4), day(-2), completed=True),
        Project(DANIEL, "Organize research feedback", "Group interview notes by theme and share the findings with the product team.", day(-1), day(5)),
        Project(DEMO, "Website Launch Planning", "Coordinate release readiness, review ownership, and keep the launch checklist current.", day(-3), day(9), (JAMIE, SARAH)),
        Project(DEMO, "Quarterly roadmap review", "Review delivery milestones and prepare a shared view of next quarter priorities.", day(4), day(16), (ALEX, JAMIE)),
        Project(ALEX, "API reliability review", "Review service health trends and agree on follow-up work for the next reliability cycle.", day(-5), day(6), (DEMO, JAMIE)),
        Project(ALEX, "Developer onboarding refresh", "Update the first-week engineering checklist and verify links to current team guidance.", day(0), day(6), (DANIEL,)),
        Project(JAMIE, "Accessibility audit", "Review key launch flows with keyboard and screen-reader checks, then share prioritized fixes.", day(-2), day(8), (SARAH,)),
        Project(SARAH, "Design system rollout", "Coordinate component adoption and confirm the release examples with engineering.", day(-7), day(-1), (ALEX, DANIEL), completed=True),
        Project(SARAH, "Mobile release checklist", "Review mobile-specific polish, QA notes, and final handoff items for the release.", day(7), day(20), (DEMO, JAMIE)),
        Project(DANIEL, "Customer feedback synthesis", "Summarize recurring customer feedback and share practical recommendations with design.", day(-3), day(3), (SARAH,)),
    )


class SeedError(RuntimeError):
    pass


class ApiError(SeedError):
    def __init__(self, status: int, path: str):
        self.status = status
        self.path = path
        super().__init__(f"API request to {path} returned HTTP {status}.")


class ApiClient:
    def __init__(self, origin: str):
        if origin != API_ORIGIN:
            raise SeedError(f"The seed runner is restricted to {API_ORIGIN}.")
        self.origin = origin
        self.token: str | None = None

    def request(self, method: str, path: str, body: dict | None = None, token: str | None = None):
        headers = {"Accept": "application/json", "Cache-Control": "no-store"}
        credential = token if token is not None else self.token
        if credential:
            headers["Authorization"] = f"Bearer {credential}"
        data = None
        if body is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(body).encode()
        request = Request(self.origin + path, data=data, headers=headers, method=method)
        try:
            with urlopen(request, timeout=30) as response:
                payload = response.read()
        except HTTPError as error:
            raise ApiError(error.code, path) from None
        except URLError:
            raise SeedError(f"Could not reach the DoTogether API at {self.origin}.") from None
        if not payload:
            return None
        try:
            return json.loads(payload)
        except json.JSONDecodeError:
            raise SeedError(f"The DoTogether API returned an invalid response for {path}.") from None


def ensure_account(api: ApiClient, account: Account, password: str) -> tuple[dict, bool]:
    created = False
    try:
        login = api.request("POST", "/auth/login", {"email": account.email, "password": password})
    except ApiError as error:
        if error.status != 401:
            raise
        try:
            api.request("POST", "/users/signup", {
                "email": account.email,
                "password": password,
                "name": account.name,
                "department": account.department,
                "position": account.position,
            })
        except ApiError as signup_error:
            if signup_error.status == 400:
                raise SeedError(
                    f"{account.email} already exists but the supplied password could not authenticate it; "
                    "the existing account was left unchanged."
                ) from None
            raise
        created = True
        login = api.request("POST", "/auth/login", {"email": account.email, "password": password})

    token = login["access_token"]
    profile = api.request("GET", "/users/me", token=token)
    expected = {"email": account.email, "name": account.name, "department": account.department,
                "position": account.position}
    if any(profile.get(key) != value for key, value in expected.items()):
        raise SeedError(f"{account.email} does not match the approved demo identity; no account fields were changed.")
    if profile.get("is_super_admin"):
        raise SeedError(f"{account.email} is privileged; the seed runner will not use or change it.")
    return {"id": profile["id"], "token": token}, created


def accept_invitation(api: ApiClient, invitation_id: int, token: str) -> None:
    api.request("POST", f"/collaborations/{invitation_id}/respond", {"status": "accepted"}, token=token)


def ensure_project(api: ApiClient, spec: Project, accounts: dict[str, dict]) -> tuple[dict, bool]:
    owner = accounts[spec.owner]
    visible = api.request("GET", "/projects/", token=owner["token"])
    matches = [row for row in visible if row["title"] == spec.title]
    if len(matches) > 1:
        raise SeedError(f"Multiple projects named {spec.title!r} are owned or visible to {spec.owner}; stopped.")

    if matches:
        project = matches[0]
        if project["leader_id"] != owner["id"]:
            raise SeedError(f"Project {spec.title!r} is visible but not owned by its expected demo account; stopped.")
        if project["description"] != spec.description or project["start_date"] != spec.start_date:
            raise SeedError(f"Existing project {spec.title!r} does not match the seed definition; it was left unchanged.")
        expected_type = "team" if spec.participants else "personal"
        if project["project_type"] != expected_type:
            raise SeedError(f"Existing project {spec.title!r} has a different project type; it was left unchanged.")
        if bool(project["is_completed"]) != spec.completed:
            raise SeedError(f"Existing project {spec.title!r} has a different completion state; it was left unchanged.")
        if not spec.completed and project["due_date"] != spec.due_date:
            raise SeedError(f"Existing project {spec.title!r} has a different deadline; it was left unchanged.")
        created = False
    else:
        payload = {
            "title": spec.title,
            "description": spec.description,
            "start_date": spec.start_date,
            "due_date": spec.due_date,
        }
        if spec.participants:
            payload["invitee_ids"] = [accounts[email]["id"] for email in spec.participants]
        project = api.request("POST", "/projects/", payload, token=owner["token"])
        created = True

    if spec.participants:
        invitations = api.request("GET", f"/collaborations/project/{project['id']}", token=owner["token"])
        expected_ids = {accounts[email]["id"] for email in spec.participants}
        actual_ids = {row["user_id"] for row in invitations}
        if actual_ids != expected_ids:
            raise SeedError(f"Project {spec.title!r} has unexpected or missing invitation records; stopped without changes.")
        for row in invitations:
            if row["status"] == "pending":
                if project["is_completed"]:
                    raise SeedError(f"Completed project {spec.title!r} still has a pending invitation; stopped.")
                accept_invitation(api, row["id"], accounts[next(email for email in spec.participants
                                                                  if accounts[email]["id"] == row["user_id"])]["token"])
            elif row["status"] != "accepted":
                raise SeedError(f"Project {spec.title!r} contains a non-accepted invitation; it was left unchanged.")
        team = api.request("GET", f"/projects/{project['id']}/team", token=owner["token"])
        accepted_ids = {member["id"] for member in team["members"]}
        if accepted_ids != expected_ids:
            raise SeedError(f"Project {spec.title!r} does not have the expected accepted participants.")
    if created and spec.completed:
        project = api.request("PUT", f"/projects/{project['id']}",
                              {"is_completed": True, "completion_timezone": "America/Vancouver"},
                              token=owner["token"])
    return project, created


def seed(api: ApiClient, passwords: dict[str, str]) -> dict[str, int]:
    projects = projects_for(datetime.now(VANCOUVER).date())
    accounts: dict[str, dict] = {}
    created_users = 0
    for account in ACCOUNTS:
        result, created = ensure_account(api, account, passwords[account.email])
        accounts[account.email] = result
        created_users += int(created)

    created_projects = 0
    reused_projects = 0
    completed_projects = 0
    for spec in projects:
        project, created = ensure_project(api, spec, accounts)
        created_projects += int(created)
        reused_projects += int(not created)
        completed_projects += int(bool(project["is_completed"]))

    return {
        "created_accounts": created_users,
        "reused_accounts": len(ACCOUNTS) - created_users,
        "created_projects": created_projects,
        "reused_projects": reused_projects,
        "total_projects": len(projects),
        "completed_projects": completed_projects,
        "team_projects": sum(bool(spec.participants) for spec in projects),
        "personal_projects": sum(not spec.participants for spec in projects),
        "accepted_participant_links": sum(len(spec.participants) for spec in projects),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--api-origin", default=API_ORIGIN, help="Must be the approved DoTogether production API origin.")
    args = parser.parse_args()
    try:
        api = ApiClient(args.api_origin)
        passwords = {}
        for account in ACCOUNTS:
            password = getpass(f"Password for {account.email}: ")
            if not password:
                raise SeedError("Empty passwords are not accepted; no further requests were sent.")
            passwords[account.email] = password
        summary = seed(api, passwords)
    except (SeedError, KeyError) as error:
        print(f"Demo seed stopped safely: {error}", file=sys.stderr)
        return 1
    except (TimeoutError, OSError):
        print("Demo seed stopped safely after a connection error; rerun to reconcile existing records.", file=sys.stderr)
        return 1
    print(json.dumps(summary, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
