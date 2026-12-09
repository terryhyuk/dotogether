import os
from urllib.parse import urlsplit

from dotenv import load_dotenv
from sqlalchemy.engine import URL, make_url
from sqlalchemy.exc import ArgumentError

hosted = "RENDER" in os.environ or "RENDER_SERVICE_ID" in os.environ
if not hosted and os.getenv("APP_ENV") != "production":
    load_dotenv()

environment = os.getenv("APP_ENV", "development")
if hosted and environment != "production":
    raise RuntimeError("Render requires APP_ENV=production.")
if environment not in {"development", "production"}:
    raise RuntimeError("APP_ENV must be development or production.")
production = environment == "production"


def cors_origins() -> list[str]:
    origins = [value.strip() for value in os.getenv("CORS_ALLOWED_ORIGINS", "").split(",")]
    for origin in origins:
        try:
            parsed = urlsplit(origin)
            port = parsed.port
        except ValueError:
            raise RuntimeError("Configure exact HTTPS origins in CORS_ALLOWED_ORIGINS.") from None
        if (
            parsed.scheme != "https" or not parsed.hostname or "*" in origin
            or parsed.username is not None or parsed.password is not None
            or parsed.path or parsed.query or parsed.fragment
            or (port is not None and port <= 0)
            or origin != f"https://{parsed.netloc}"
            or any(character.isspace() for character in origin)
        ):
            raise RuntimeError("Configure exact HTTPS origins in CORS_ALLOWED_ORIGINS.")
    return origins


def production_database_url(raw_url: str | None) -> URL:
    if any(name.startswith("PG") for name in os.environ):
        raise RuntimeError("Remove inherited PG environment variables in production.")

    try:
        url = make_url(raw_url or "")
    except (ArgumentError, ValueError):
        raise RuntimeError("Configure a valid production DATABASE_URL.") from None
    sslmode = url.query.get("sslmode")
    encryption_only = os.getenv("ALLOW_UNVERIFIED_DATABASE_TLS") == "1"
    if (
        url.drivername != "postgresql+psycopg2"
        or url.database != "dotogether"
        or url.username != "dotogether_user"
        or not url.password
        or not url.host
        or any(character in url.host for character in ",/\\")
        or url.port is None
        or not 1 <= url.port <= 65535
        or set(url.query) - {"sslmode", "sslrootcert"}
    ):
        raise RuntimeError("DATABASE_URL must use the dedicated DoTogether database, role, host, and port.")
    if sslmode != "verify-full" and not (sslmode == "require" and encryption_only):
        raise RuntimeError("DATABASE_URL requires sslmode=verify-full unless encryption-only TLS is approved.")
    if "sslrootcert" in url.query and (sslmode != "verify-full" or not isinstance(url.query["sslrootcert"], str)
                                     or not url.query["sslrootcert"]):
        raise RuntimeError("Configure a single SSL root certificate only with sslmode=verify-full.")
    return url
