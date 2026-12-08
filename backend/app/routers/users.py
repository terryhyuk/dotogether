from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.database import get_db
from app import models, schemas
from app.utils.security import hash_password
from app.routers.auth import get_current_user

router = APIRouter(prefix="/users", tags=["Users"])


@router.post("/signup", response_model=schemas.UserOut)
def signup(req: schemas.UserCreate, db: Session = Depends(get_db)):
    def email_exists() -> bool:
        return db.query(models.User.id).filter_by(email=req.email).first() is not None

    if email_exists():
        raise HTTPException(status_code=400, detail="Email already registered")

    user = models.User(
        email=req.email,
        password_hash=hash_password(req.password),
        name=req.name,
        department=req.department,
        position=req.position,
    )

    db.add(user)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        if getattr(error.orig, "pgcode", None) == "23505" and email_exists():
            raise HTTPException(status_code=400, detail="Email already registered") from error
        raise
    db.refresh(user)
    return user


@router.get("/me", response_model=schemas.UserOut)
def read_current_user(current_user: models.User = Depends(get_current_user)):
    return current_user


@router.get("", response_model=list[schemas.InviteeOut])
def search_users(
    q: str = Query(min_length=1, max_length=100),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    query = q.strip()
    if not query:
        raise HTTPException(status_code=422, detail="Enter a name or department.")
    return db.query(models.User).filter(
        models.User.id != current_user.id,
        or_(
            models.User.name.icontains(query, autoescape=True),
            models.User.department.icontains(query, autoescape=True),
        ),
    ).order_by(models.User.name, models.User.id).limit(25).all()
