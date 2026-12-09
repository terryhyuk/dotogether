"""Start and clean up a private DOT-17 browser integration environment."""
from contextlib import ExitStack, closing
from pathlib import Path
import os
import re
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

import psycopg2
from psycopg2 import sql
from sqlalchemy.engine import URL


ROOT = Path(__file__).resolve().parents[1]
FRONTEND = ROOT / "frontend"


class NoReadinessRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        # Let urllib raise HTTPError for the original response without opening Location.
        return None


HTTP = build_opener(ProxyHandler({}), NoReadinessRedirects())


def clean_environment():
    excluded = {
        "DATABASE_URL", "JWT_SECRET_KEY", "APP_ENV", "CORS_ALLOWED_ORIGINS", "PYTHONPATH", "NODE_OPTIONS", "NODE_USE_ENV_PROXY",
        "RENDER", "RENDER_SERVICE_ID", "ALLOW_UNVERIFIED_DATABASE_TLS",
        "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "FORCE_COLOR",
    }
    return {
        key: value for key, value in os.environ.items()
        if key.upper() not in excluded and not key.startswith(("PG", "DOT17_", "VITE_"))
    }


def stop_process(process):
    if process.poll() is not None:
        return
    os.killpg(process.pid, signal.SIGTERM)
    try:
        process.wait(timeout=10)
    except subprocess.TimeoutExpired:
        os.killpg(process.pid, signal.SIGKILL)
        process.wait(timeout=5)


def start_process(stack, command, cwd, env, log, descriptors=()):
    output = stack.enter_context(log.open("w"))
    child = subprocess.Popen(
        command, cwd=cwd, env=env, pass_fds=descriptors, start_new_session=True,
        stdout=output, stderr=subprocess.STDOUT,
    )
    stack.callback(stop_process, child)
    return child


def wait_http(child, url, expected, marker=None):
    deadline = time.monotonic() + 20
    headers = {"X-Dot17-Control": marker} if marker else {}
    while time.monotonic() < deadline and child.poll() is None:
        try:
            with HTTP.open(Request(url, headers=headers), timeout=0.4) as response:
                if response.read() == expected:
                    return
        except HTTPError as error:
            with error:
                if 300 <= error.code < 400:
                    raise RuntimeError("Test server readiness probe rejected an HTTP redirect.") from None
        except (URLError, TimeoutError, ConnectionError):
            pass
        time.sleep(0.05)
    raise RuntimeError("Owned test server failed its readiness check. See the private run logs.")


def postgres(stack, work, env):
    data = work / "db"
    port = 55433
    identity = secrets.token_hex(12)
    role = "dot17_" + identity
    database = "work_" + identity
    marker = work / "dot17-cluster"
    marker.write_text(identity)
    def command(args, **kwargs):
        subprocess.run(args, check=True, env=env, stdout=subprocess.DEVNULL, **kwargs)

    command(["initdb", "-D", str(data), "-U", role, "--auth=trust", "--no-locale", "--encoding=UTF8"])

    def stop():
        if (data / "postmaster.pid").exists():
            command(["pg_ctl", "-D", str(data), "-m", "fast", "-w", "stop"])

    stack.callback(stop)
    command(["pg_ctl", "-D", str(data), "-l", str(work / "postgres.log"),
             "-o", f"-c listen_addresses='' -k {work} -p {port} -c shared_buffers=32MB", "-w", "start"])
    if (
        work.resolve().parent != Path("/tmp").resolve()
        or not re.fullmatch(r"dot17-[a-z0-9_]+", work.name)
        or work.stat().st_uid != os.getuid() or work.stat().st_mode & 0o077
        or marker.read_text() != identity
    ):
        raise RuntimeError("Unsafe PostgreSQL socket directory.")

    def connect_verified(name):
        connection = psycopg2.connect(
            host=str(work), port=port, user=role, dbname=name, connect_timeout=3,
        )
        try:
            connection.autocommit = True
            with connection.cursor() as cursor:
                cursor.execute(
                    "SELECT current_database(), current_user, inet_server_addr(), current_setting('data_directory')"
                )
                actual_db, actual_role, listen_address, actual_directory = cursor.fetchone()
                if (actual_db, actual_role, listen_address, Path(actual_directory).resolve()) != (
                    name, role, None, data.resolve(),
                ):
                    raise RuntimeError("PostgreSQL identity verification failed.")
        except BaseException:
            connection.close()
            raise
        return connection

    with closing(connect_verified("postgres")) as connection, connection.cursor() as cursor:
        cursor.execute(sql.SQL("CREATE DATABASE {} TEMPLATE template0").format(sql.Identifier(database)))
    with closing(connect_verified(database)) as connection, connection.cursor() as cursor:
        cursor.execute("SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")
        if cursor.fetchone() != (0,):
            raise RuntimeError("Expected an empty E2E database.")

    print("PostgreSQL verified: private Unix socket, matching database and role, empty public schema.", flush=True)
    url = URL.create("postgresql+psycopg2", username=role, database=database,
                     query={"host": str(work), "port": str(port)})
    return str(url), int((data / "postmaster.pid").read_text().splitlines()[0])


def reserve(stack):
    listener = stack.enter_context(socket.socket())
    listener.bind(("127.0.0.1", 0))
    return listener, listener.getsockname()[1]


def rss_mib(roots):
    output = subprocess.check_output(["ps", "-axo", "pid=,ppid=,rss="], text=True)
    processes = [tuple(map(int, row.split())) for row in output.splitlines() if row.strip()]
    included = set(roots)
    while True:
        descendants = {pid for pid, parent, _ in processes if parent in included}
        if descendants <= included:
            break
        included.update(descendants)
    return sum(rss for pid, _, rss in processes if pid in included) / 1024


def run(work, artifacts, args):
    env = clean_environment()
    started = time.monotonic()
    peak = 0.0
    with ExitStack() as stack:
        dsn, postgres_pid = postgres(stack, work, env)
        backend_socket, backend_port = reserve(stack)
        vite_socket, vite_port = reserve(stack)
        api_socket, api_port = reserve(stack)
        control = secrets.token_hex(24)
        ui_url = f"http://127.0.0.1:{vite_port}"
        api_url = f"http://127.0.0.1:{api_port}"
        backend_url = f"http://127.0.0.1:{backend_port}"
        backend = start_process(
            stack, [sys.executable, "-m", "uvicorn", "app.main:app", "--fd", str(backend_socket.fileno()),
                    "--workers", "1", "--no-access-log"],
            ROOT / "backend", dict(env, DATABASE_URL=dsn, JWT_SECRET_KEY=secrets.token_hex(32),
                                  PYTHON_DOTENV_DISABLED="1", TZ="UTC"),
            artifacts / "backend.log", (backend_socket.fileno(),),
        )
        backend_socket.close()
        wait_http(backend, backend_url + "/health", b'{"status":"ok"}')
        e2e_env = dict(env, DOT17_UI_URL=ui_url, DOT17_API_URL=api_url, DOT17_BACKEND_URL=backend_url,
                       DOT17_CONTROL=control, DOT17_ARTIFACTS=str(artifacts), TZ="UTC")
        # Vite and its API forwarder use strict, dedicated ports, so a collision fails startup.
        vite_socket.close()
        api_socket.close()
        vite = start_process(
            stack, ["node", "node_modules/vite/bin/vite.js", "--config", "e2e/vite.config.ts"],
            FRONTEND, e2e_env, artifacts / "vite.log",
        )
        wait_http(vite, ui_url + "/__dot17_ready", b"ready", control)
        wait_http(vite, api_url + "/__dot17_ready", b"ready", control)
        wait_http(vite, api_url + "/health", b'{"status":"ok"}')

        process = subprocess.Popen(
            ["node", "node_modules/@playwright/test/cli.js", "test", *args],
            cwd=FRONTEND, env=e2e_env, start_new_session=True,
        )
        stack.callback(stop_process, process)
        while process.poll() is None:
            try:
                peak = max(peak, rss_mib({os.getpid(), postgres_pid, backend.pid, vite.pid, process.pid}))
            except (OSError, subprocess.CalledProcessError):
                pass
            try:
                process.wait(timeout=0.25)
            except subprocess.TimeoutExpired:
                continue
        result = process.returncode

    if (work / "db" / "postmaster.pid").exists():
        raise RuntimeError("Disposable PostgreSQL did not stop cleanly.")
    for port in (vite_port, api_port, backend_port):
        with socket.socket() as probe:
            probe.settimeout(0.4)
            if probe.connect_ex(("127.0.0.1", port)) == 0:
                raise RuntimeError("A test port is still listening after cleanup.")
    print(f"E2E elapsed: {time.monotonic() - started:.1f}s. Peak sampled process-tree RSS: {peak:.0f} MiB.", flush=True)
    print("Owned test servers and PostgreSQL stopped.", flush=True)
    return result


def main():
    artifacts = Path(tempfile.mkdtemp(prefix="dot17-artifacts-", dir="/tmp"))
    result = 1
    try:
        with tempfile.TemporaryDirectory(prefix="dot17-", dir="/tmp") as directory:
            result = run(Path(directory), artifacts, sys.argv[1:])
        print("Disposable database directory removed.", flush=True)
        return result
    finally:
        if result == 0:
            shutil.rmtree(artifacts)
        else:
            print(f"Private failure artifacts: {artifacts}", file=sys.stderr)


if __name__ == "__main__":
    def terminate(_signum, _frame):
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, terminate)
    sys.exit(main())
