import os
from pathlib import Path
import re
import secrets
import socket
import subprocess
import sys
import time
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.exc import ArgumentError
from sqlalchemy.pool import NullPool


def pytest_configure():
    raw_url = os.environ.get("TEST_DATABASE_URL")
    if not raw_url:
        raise pytest.UsageError("TEST_DATABASE_URL is required. Run python tests/run_isolated.py.")
    if any(key.startswith("PG") for key in os.environ):
        raise pytest.UsageError("PostgreSQL environment overrides are disabled. Use the isolated runner.")

    try:
        url = make_url(raw_url)
        root = Path(url.query.get("host", "")).resolve()
        valid = (
            url.drivername == "postgresql+psycopg2"
            and url.host is None and url.port is None and url.password is None
            and url.database == "postgres"
            and set(url.query) == {"host", "port"} and url.query["port"] == "55432"
            and root.parent == Path("/tmp").resolve() and root.name.startswith("dot15-")
            and root.stat().st_uid == os.getuid() and root.stat().st_mode & 0o077 == 0
            and re.fullmatch(r"dot15_[0-9a-f]{32}", url.username or "")
            and (root / "dot15-cluster").read_text() == url.username
        )
    except (ArgumentError, ValueError, TypeError, OSError, AttributeError):
        valid = False
    if not valid:
        raise pytest.UsageError("Rejected TEST_DATABASE_URL. Use the disposable PostgreSQL runner.")

    engine = create_engine(url, poolclass=NullPool)
    try:
        with engine.connect() as connection:
            database, role, tcp_address, data_dir = connection.exec_driver_sql(
                "SELECT current_database(), current_user, inet_server_addr(), current_setting('data_directory')"
            ).one()
            if (database, role, tcp_address, Path(data_dir).resolve()) != (
                "postgres", url.username, None, root / "data",
            ):
                raise pytest.UsageError("Connected PostgreSQL instance failed isolation verification.")
    finally:
        engine.dispose()


@pytest.fixture
def database():
    admin_url = make_url(os.environ["TEST_DATABASE_URL"])
    admin = create_engine(admin_url, isolation_level="AUTOCOMMIT", poolclass=NullPool)
    name = "dot15_" + uuid4().hex
    try:
        with admin.connect() as connection:
            connection.exec_driver_sql(f'CREATE DATABASE "{name}"')
        url = admin_url.set(database=name)
        engine = create_engine(url, poolclass=NullPool)
        try:
            yield url, engine
        finally:
            engine.dispose()
            with admin.connect() as connection:
                connection.exec_driver_sql(f'DROP DATABASE "{name}"')
    finally:
        admin.dispose()


@pytest.fixture
def completion_clock(request):
    return getattr(request, "param", None)


@pytest.fixture
def api(database, tmp_path, completion_clock):
    url, engine = database
    with engine.connect() as connection:
        assert connection.exec_driver_sql("SELECT current_database(), current_user, inet_server_addr()").one() == (
            url.database, url.username, None,
        )

    secret = secrets.token_hex(32)
    env = dict(os.environ, DATABASE_URL=str(url), JWT_SECRET_KEY=secret, PYTHON_DOTENV_DISABLED="1", APP_ENV="development")
    # Pass the already bound loopback socket to Uvicorn to avoid a port selection race.
    with socket.socket() as listener, (tmp_path / "api.log").open("w+") as log:
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
        if completion_clock is None:
            command = [sys.executable, "-m", "uvicorn", "app.main:app"]
        else:
            command = [
                sys.executable, "-c", """
from datetime import datetime
import sys
import uvicorn
from app.routers import projects

class FrozenClock(datetime):
    @classmethod
    def now(cls, tz=None):
        return datetime.fromisoformat(sys.argv[1]).astimezone(tz)

projects.datetime = FrozenClock
uvicorn.run("app.main:app", fd=int(sys.argv[2]))
""", completion_clock,
            ]
        socket_arguments = ["--fd", str(listener.fileno())] if completion_clock is None else [str(listener.fileno())]
        process = subprocess.Popen(
            command + socket_arguments,
            env=env, pass_fds=(listener.fileno(),), stdout=log, stderr=log,
        )
        try:
            with httpx.Client(base_url=f"http://127.0.0.1:{port}", timeout=5, trust_env=False) as client:
                deadline = time.monotonic() + 10
                while time.monotonic() < deadline and process.poll() is None:
                    try:
                        if client.get("/health", timeout=0.25).status_code == 200:
                            break
                    except httpx.TransportError:
                        time.sleep(0.05)
                else:
                    log.seek(0)
                    pytest.fail(f"Test API failed to start:\n{log.read()}")
                yield client, secret
        finally:
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=5)


@pytest.fixture
def client(api):
    return api[0]


@pytest.fixture
def account(client):
    def create(name, position="employee", department="Dev"):
        payload = {
            "name": name, "email": f"{name.lower()}@example.test", "password": "fixture-password",
            "position": position, "department": department,
        }
        response = client.post("/users/signup", json=payload)
        assert response.status_code == 200, response.text
        user = response.json()
        login = client.post("/auth/login", json={key: payload[key] for key in ("email", "password")})
        assert login.status_code == 200, login.text
        return user["id"], {"Authorization": "Bearer " + login.json()["access_token"]}

    return create


@pytest.fixture
def project(client):
    def create(owner, **overrides):
        payload = {"title": "Synthetic project", "start_date": "2040-03-01", "due_date": "2040-03-10"}
        response = client.post("/projects/", headers=owner[1], json=payload | overrides)
        assert response.status_code == 201, response.text
        return response.json()

    return create


@pytest.fixture
def accept(client):
    def respond(invitee):
        pending = client.get("/collaborations/pending", headers=invitee[1]).json()
        invitation_id = pending[0]["id"]
        response = client.post(
            f"/collaborations/{invitation_id}/respond", headers=invitee[1], json={"status": "accepted"}
        )
        assert response.status_code == 204, response.text
        return invitation_id

    return respond
