import os
from pathlib import Path
import subprocess
import sys

import pytest
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.pool import NullPool


def test_guarded_bootstrap_in_disposable_cluster():
    admin_url = make_url(os.environ["TEST_DATABASE_URL"])
    admin = create_engine(admin_url, isolation_level="AUTOCOMMIT", poolclass=NullPool)
    try:
        with admin.connect() as connection:
            connection.exec_driver_sql("CREATE ROLE dotogether_user LOGIN")
            connection.exec_driver_sql("CREATE DATABASE dotogether OWNER dotogether_user")
    finally:
        admin.dispose()

    script = """
import os
from unittest.mock import patch
from sqlalchemy import create_engine, event, inspect
from app import bootstrap_database
from app.bootstrap_database import initialize_schema
from app.database import engine


def expect_refusal(connection, reason):
    try:
        initialize_schema(connection)
    except RuntimeError as error:
        assert reason in str(error)
    else:
        raise AssertionError("Bootstrap accepted an unexpected target or schema")


with create_engine(engine.url.set(database="postgres")).begin() as connection:
    expect_refusal(connection, "Unexpected database")
with create_engine(engine.url.set(username=os.environ["BOOTSTRAP_TEST_ADMIN_ROLE"])).begin() as connection:
    expect_refusal(connection, "Unexpected database")
with engine.begin() as connection:
    connection.exec_driver_sql("CREATE SCHEMA unexpected_application")
    connection.exec_driver_sql("CREATE TABLE unexpected_application.existing (id integer)")
    expect_refusal(connection, "Unexpected non-system schema")
    assert not inspect(connection).get_table_names(schema="public")
    connection.exec_driver_sql("DROP TABLE unexpected_application.existing")
    connection.exec_driver_sql("DROP SCHEMA unexpected_application")


def fail_after_ddl(connection, inspector, tables):
    assert set(inspector.get_table_names(schema="public")) == {table.name for table in tables}
    assert inspector.get_sequence_names(schema="public")
    raise RuntimeError("Forced verification failure after DDL")


# Replace only the SSL probe for this Unix-socket test. Exercise the actual transaction wrapper.
def simulate_ssl(conn, cursor, statement, parameters, context, executemany):
    if statement == "SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()":
        return "SELECT true", parameters
    return statement, parameters


event.listen(engine, "before_cursor_execute", simulate_ssl, retval=True)
try:
    with patch.object(bootstrap_database, "_verify_schema", side_effect=fail_after_ddl):
        try:
            bootstrap_database._initialize_database()
        except RuntimeError as error:
            assert str(error) == "Forced verification failure after DDL"
        else:
            raise AssertionError("Verification failure did not propagate")
finally:
    event.remove(engine, "before_cursor_execute", simulate_ssl)
with engine.connect() as connection:
    assert connection.exec_driver_sql(
        "SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace"
    ).scalar_one() == 0
with engine.begin() as connection:
    assert initialize_schema(connection)
    assert set(inspect(connection).get_table_names(schema="public")) == {
        "users", "projects", "collaboration_requests", "deadline_extensions",
        "notifications", "project_preferences", "admin_deletion_audit",
    }
with engine.begin() as connection:
    assert not initialize_schema(connection)
    connection.exec_driver_sql("DROP INDEX public.uq_users_super_admin")
    connection.exec_driver_sql(
        "CREATE UNIQUE INDEX uq_users_super_admin ON public.users (is_super_admin) WHERE NOT is_super_admin"
    )
    expect_refusal(connection, "indexes or unique constraints")
    connection.exec_driver_sql("DROP INDEX public.uq_users_super_admin")
    connection.exec_driver_sql(
        "CREATE UNIQUE INDEX uq_users_super_admin ON public.users (is_super_admin) WHERE is_super_admin"
    )
    connection.exec_driver_sql("ALTER TABLE public.projects ALTER COLUMN title DROP NOT NULL")
    expect_refusal(connection, "nullability")
    connection.exec_driver_sql("ALTER TABLE public.projects ALTER COLUMN title SET NOT NULL")
    connection.exec_driver_sql("DROP TABLE public.project_preferences")
    expect_refusal(connection, "partial schema")
    assert not inspect(connection).has_table("project_preferences", schema="public")
"""
    target = admin_url.set(database="dotogether", username="dotogether_user")
    env = dict(os.environ, DATABASE_URL=str(target), APP_ENV="development",
               BOOTSTRAP_TEST_ADMIN_ROLE=admin_url.username)
    subprocess.run(
        [sys.executable, "-c", script], cwd=Path(__file__).resolve().parents[1], env=env, check=True,
    )


def test_production_app_configuration_without_database_access():
    script = """
from fastapi.testclient import TestClient
from sqlalchemy import event

from app.database import engine


@event.listens_for(engine, "do_connect")
def reject_database_connection(*args):
    raise AssertionError("Production app startup attempted to connect to PostgreSQL")


from app.main import app

with TestClient(app) as client:
    assert client.get("/health").json() == {"status": "ok"}
    for path in ("/docs", "/redoc", "/openapi.json"):
        assert client.get(path).status_code == 404
    for path in ("/projects", "/events/projects"):
        headers = {
            "Origin": "https://ui.example.invalid",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "Authorization, Content-Type",
        }
        allowed = client.options(path, headers=headers)
        assert allowed.status_code == 200
        assert allowed.headers["Access-Control-Allow-Origin"] == headers["Origin"]
        assert "Access-Control-Allow-Credentials" not in allowed.headers
        headers["Origin"] = "https://unapproved.example.invalid"
        denied = client.options(path, headers=headers)
        assert denied.status_code == 400
        assert "Access-Control-Allow-Origin" not in denied.headers
"""
    env = dict(
        os.environ,
        APP_ENV="production",
        DATABASE_URL="postgresql+psycopg2://dotogether_user:placeholder@db.invalid:5432/dotogether?sslmode=verify-full",
        CORS_ALLOWED_ORIGINS="https://ui.example.invalid",
        JWT_SECRET_KEY="synthetic-local-test-key",
    )
    subprocess.run(
        [sys.executable, "-c", script], cwd=Path(__file__).resolve().parents[1], env=env, check=True,
    )


@pytest.mark.parametrize("app_env", [None, "development", "invalid"])
def test_render_refuses_unsafe_app_env_before_engine_creation(app_env):
    env = dict(os.environ, RENDER="true")
    if app_env is None:
        env.pop("APP_ENV", None)
    else:
        env["APP_ENV"] = app_env
    result = subprocess.run(
        [sys.executable, "-c", "import sqlalchemy; sqlalchemy.create_engine = None; import app.main"],
        cwd=Path(__file__).resolve().parents[1], env=env, capture_output=True, text=True, check=False,
    )
    assert result.returncode != 0
    assert "Render requires APP_ENV=production." in result.stderr


@pytest.mark.parametrize(
    ("host", "port", "query", "approved_host", "approved_port", "overrides", "error"),
    [
        ("other.invalid", "5432", "sslmode=verify-full", "db.invalid", "5432", {}, "approved hostname and port"),
        ("db.invalid", "6543", "sslmode=verify-full", "db.invalid", "5432", {}, "approved hostname and port"),
        ("db.invalid", "", "sslmode=verify-full", "db.invalid", "5432", {}, "host, and port"),
        ("db.invalid", "5432", "sslmode=require", "db.invalid", "5432", {}, "sslmode=verify-full"),
        ("db.invalid", "5432", "sslmode=disable", "db.invalid", "5432",
         {"ALLOW_UNVERIFIED_DATABASE_TLS": "1"}, "sslmode=verify-full"),
        ("db.invalid", "5432", "sslmode=verify-full&hostaddr=192.0.2.1", "db.invalid", "5432", {}, "host, and port"),
        ("db.invalid", "5432", "sslmode=verify-full", "db.invalid", "5432",
         {"PGHOSTADDR": "192.0.2.1"}, "Remove inherited PG environment variables"),
        ("db.invalid", "5432", "sslmode=verify-full", "db.invalid", "5432",
         {"PGSERVICE": "redirected"}, "Remove inherited PG environment variables"),
    ],
)
def test_bootstrap_rejects_unsafe_connection_before_connecting(
    host, port, query, approved_host, approved_port, overrides, error,
):
    env = dict(os.environ, APP_ENV="production")
    authority = f"{host}:{port}" if port else host
    env["DATABASE_URL"] = f"postgresql+psycopg2://dotogether_user:placeholder@{authority}/dotogether?{query}"
    env.update(overrides)
    script = """
import runpy
import psycopg2


def reject_connect(*args, **kwargs):
    raise AssertionError("Unsafe connection reached psycopg2")


psycopg2.connect = reject_connect
runpy.run_module("app.bootstrap_database", run_name="__main__")
"""
    result = subprocess.run(
        [sys.executable, "-c", script, "--expected-host", approved_host, "--expected-port", approved_port],
        cwd=Path(__file__).resolve().parents[1], env=env, capture_output=True, text=True, check=False,
    )
    assert result.returncode != 0
    assert error in result.stderr
    assert "Unsafe connection reached psycopg2" not in result.stderr
