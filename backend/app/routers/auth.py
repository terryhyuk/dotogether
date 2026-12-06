from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session

from app.database import get_db
from app import models, schemas
from app.utils.security import (verify_password, create_access_token, decode_access_token)

router = APIRouter(prefix="/auth", tags=["Auth"])


@router.post("/login", response_model=schemas.Token)
def login(req: schemas.UserLogin, db: Session = Depends(get_db)):
    # Find user by email
    user = db.query(models.User).filter(
        models.User.email == req.email
    ).first()

    # Verify password
    if not user or not verify_password(req.password, user.password_hash):
        raise HTTPException(
            status_code=401,
            detail="Invalid email or password"
        )

    # Create JWT access token
    access_token = create_access_token(
        data={"sub": str(user.id)}
    )

    return {
        "access_token": access_token,
        "token_type": "bearer"
    }

bearer_scheme = HTTPBearer(auto_error=False)


def authenticate_user(
    credentials: HTTPAuthorizationCredentials | None,
    db: Session,
) -> tuple[models.User, int]:
    unauthorized = HTTPException(
        status_code=401,
        detail="Authentication required or session expired",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if credentials is None:
        raise unauthorized

    payload = decode_access_token(credentials.credentials)
    if payload is None:
        raise unauthorized
    subject = payload["sub"]
    if not isinstance(subject, str) or not subject.isascii() or not subject.isdecimal() or len(subject) > 10:
        raise unauthorized
    user_id = int(subject)
    if not 0 < user_id <= 2_147_483_647:
        raise unauthorized

    user = db.query(models.User).filter(
        models.User.id == user_id
    ).first()

    if not user:
        raise unauthorized

    return user, payload["exp"]


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> models.User:
    user, _ = authenticate_user(credentials, db)
    return user
