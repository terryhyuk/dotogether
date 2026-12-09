import os
import subprocess
import sys

import pytest


@pytest.mark.parametrize("unsafe_url,expected", [
    (None, "TEST_DATABASE_URL is required"),
    ("postgresql+psycopg2://dummy@127.0.0.1:1/dotogether", "Rejected TEST_DATABASE_URL"),
])
def test_pytest_refuses_to_collect_without_disposable_postgres(unsafe_url, expected):
    env = dict(os.environ, DATABASE_URL="postgresql+psycopg2://dummy@127.0.0.1:1/dotogether")
    env.pop("TEST_DATABASE_URL", None)
    if unsafe_url is not None:
        env["TEST_DATABASE_URL"] = unsafe_url
    result = subprocess.run(
        [sys.executable, "-m", "pytest", "--collect-only", "-q", "tests/test_auth.py"],
        env=env, capture_output=True, text=True, timeout=10,
    )
    assert result.returncode == pytest.ExitCode.USAGE_ERROR
    assert expected in result.stderr
