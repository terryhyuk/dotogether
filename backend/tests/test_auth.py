from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from threading import Barrier

import jwt
import pytest
from sqlalchemy import text


SIGNUP = {
    "email": "person@example.test", "password": "synthetic-password", "name": " Person ",
    "position": "employee", "department": "Dev",
}


def test_signup_login_and_identity(client, database):
    response = client.post("/users/signup", json=SIGNUP)
    assert response.status_code == 200
    user = response.json()
    assert user == {"id": user["id"], "name": "Person", "email": SIGNUP["email"], "position": "employee",
                    "department": "Dev"}
    with database[1].connect() as connection:
        stored = connection.execute(text("SELECT password_hash FROM users")).scalar_one()
    assert stored.startswith("$argon2") and SIGNUP["password"] not in stored

    credentials = {key: SIGNUP[key] for key in ("email", "password")}
    login = client.post("/auth/login", json=credentials)
    assert login.status_code == 200 and login.json()["token_type"] == "bearer"
    headers = {"Authorization": "Bearer " + login.json()["access_token"]}
    assert client.get("/users/me", headers=headers).json() == user
    for changes in ({"password": "wrong"}, {"email": "missing@example.test"}):
        assert client.post("/auth/login", json=credentials | changes).status_code == 401
    assert client.post("/users/signup", json=SIGNUP).status_code == 400


@pytest.mark.parametrize("field", list(SIGNUP))
def test_missing_registration_fields(client, field):
    response = client.post("/users/signup", json={key: value for key, value in SIGNUP.items() if key != field})
    assert response.status_code == 422
    assert ("body", field) in {tuple(error["loc"]) for error in response.json()["detail"]}


def test_invalid_registration_and_password_redaction(client):
    invalid = {"email": "not-email", "position": "admin", "department": "dev", "name": " ", "password": " "}
    response = client.post("/users/signup", json=invalid)
    assert response.status_code == 422
    assert {error["loc"][-1] for error in response.json()["detail"]} == set(invalid)
    for endpoint in ("/users/signup", "/auth/login"):
        response = client.post(endpoint, json=SIGNUP | {"password": ["private-sentinel"]})
        assert response.status_code == 422
        assert "private-sentinel" not in response.text
        assert all("input" not in error for error in response.json()["detail"])


def test_protected_routes_and_invalid_tokens(api, account):
    client, secret = api
    user_id, _ = account("Caller")
    now = datetime.now(UTC)

    def token(subject, expires, key=secret):
        return jwt.encode({"sub": subject, "exp": expires}, key, algorithm="HS256")

    for invalid in (
        "malformed", token(str(user_id), now - timedelta(minutes=1)),
        token(str(user_id), now + timedelta(minutes=1), "fixture-wrong-signing-key-long-enough"),
        token("not-an-id", now + timedelta(minutes=1)),
        token(str(user_id + 1), now + timedelta(minutes=1)),
    ):
        response = client.get("/users/me", headers={"Authorization": "Bearer " + invalid})
        assert response.status_code == 401 and response.headers["www-authenticate"] == "Bearer"
    for path in ("/users/me", "/projects/", "/collaborations/pending", "/deadline-extensions/project/1",
                 "/users/1/schedule?month=2040-03", "/notifications", "/events/projects"):
        assert client.get(path).status_code == 401, path


def test_colleague_search_projects_only_public_profile(client, account):
    caller = account("Caller")
    colleague = account("Colleague", "manager", "Design")
    response = client.get("/users", params={"q": "design"}, headers=caller[1])
    assert response.json() == [{"id": colleague[0], "name": "Colleague", "department": "Design",
                                "position": "manager"}]
    assert client.get("/users", params={"q": "Caller"}, headers=caller[1]).json() == []
    assert client.get("/users", params={"q": " "}, headers=caller[1]).status_code == 422


def test_concurrent_duplicate_signup_creates_one_account(client, database):
    start = Barrier(2)

    def sign_up():
        start.wait(timeout=5)
        return client.post("/users/signup", json=SIGNUP).status_code

    with ThreadPoolExecutor(max_workers=2) as executor:
        results = [executor.submit(sign_up) for _ in range(2)]
        assert sorted(result.result(timeout=10) for result in results) == [200, 400]
    with database[1].connect() as connection:
        assert connection.execute(text("SELECT count(*) FROM users")).scalar_one() == 1
