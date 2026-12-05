
import os
import jwt

from datetime import datetime, timedelta, timezone
from uuid import uuid4
from dotenv import load_dotenv
from pwdlib import PasswordHash

load_dotenv()


# Password hashing
password_hash = PasswordHash.recommended()


def hash_password(pw: str) -> str:
    return password_hash.hash(pw)


def verify_password(pw: str, hashed: str) -> bool:
    return password_hash.verify(pw, hashed)


# JWT settings
SECRET_KEY = os.getenv("JWT_SECRET_KEY")

if not SECRET_KEY:
    raise RuntimeError("JWT_SECRET_KEY is not configured")

ALGORITHM = "HS256"
ACCESS_TOKEN_LIFETIME = timedelta(days=7)


# Create JWT access token
def create_access_token(
    data: dict,
    expires_delta: timedelta | None = None
) -> str:
    to_encode = data.copy()

    lifetime = ACCESS_TOKEN_LIFETIME if expires_delta is None else expires_delta
    expire = datetime.now(timezone.utc) + lifetime

    to_encode.update({"exp": expire, "jti": uuid4().hex})

    return jwt.encode(
        to_encode,
        SECRET_KEY,
        algorithm=ALGORITHM
    )


# Verify and decode JWT access token
def decode_access_token(token: str) -> dict | None:
    try:
        payload = jwt.decode(
            token,
            SECRET_KEY,
            algorithms=[ALGORITHM],
            options={"require": ["sub", "exp"]},
        )
        return payload if type(payload["exp"]) is int else None

    except (jwt.InvalidTokenError, TypeError, OverflowError):
        return None
