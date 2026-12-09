"""Run pytest inside a PostgreSQL cluster created solely for this invocation."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from uuid import uuid4

from sqlalchemy.engine import URL


def main():
    with tempfile.TemporaryDirectory(prefix="dot15-", dir="/tmp") as directory:
        root = Path(directory)
        data = root / "data"
        role = "dot15_" + uuid4().hex
        postgres_port = 55432
        subprocess.run(
            ["initdb", "-D", str(data), "-U", role, "--auth=trust", "--no-locale", "--encoding=UTF8"],
            check=True, stdout=subprocess.DEVNULL,
        )
        # The socket lives inside a private directory. PostgreSQL accepts no TCP connections.
        options = f"-c listen_addresses='' -k {directory} -p {postgres_port}"
        subprocess.run(
            ["pg_ctl", "-D", str(data), "-l", str(root / "postgres.log"), "-o", options, "-w", "start"],
            check=True,
        )
        try:
            url = URL.create(
                "postgresql+psycopg2", username=role, database="postgres",
                query={"host": directory, "port": str(postgres_port)},
            )
            (root / "dot15-cluster").write_text(role)
            environment = {
                key: value for key, value in os.environ.items()
                if not key.startswith("PG") and key not in {
                    "DATABASE_URL", "JWT_SECRET_KEY", "RENDER", "RENDER_SERVICE_ID",
                    "ALLOW_UNVERIFIED_DATABASE_TLS",
                }
            }
            environment.update(TEST_DATABASE_URL=str(url), PYTHON_DOTENV_DISABLED="1", APP_ENV="development")
            return subprocess.call([sys.executable, "-m", "pytest", *sys.argv[1:]], env=environment)
        finally:
            subprocess.run(["pg_ctl", "-D", str(data), "-m", "immediate", "-w", "stop"], check=True)


if __name__ == "__main__":
    sys.exit(main())
