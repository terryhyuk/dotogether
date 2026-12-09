import os
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, DeclarativeBase

from app.settings import production, production_database_url

DATABASE_URL = os.getenv("DATABASE_URL")

engine = create_engine(
    production_database_url(DATABASE_URL) if production else DATABASE_URL,
    pool_pre_ping=production,
    connect_args={"gssencmode": "disable"} if production else {},
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

class Base(DeclarativeBase):
    pass

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
