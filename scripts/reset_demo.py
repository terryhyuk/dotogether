"""Preview or atomically regenerate the five reserved DoTogether accounts."""
import argparse
from datetime import date, datetime
import json
import os
import sys

from pwdlib import PasswordHash
from sqlalchemy import delete, inspect, or_, select
from sqlalchemy.orm import Session

from scripts.seed_demo import ACCOUNTS, VANCOUVER, projects_for


class ResetError(RuntimeError):
    pass


def reset(db: Session, today: date, password: str | None = None,
          approved_ids: str | None = None) -> dict:
    from app.bootstrap_database import _verify_schema
    from app.models import (
        Base, CollaborationRequest, DeadlineExtension, Notification, Project, ProjectPreference, User,
    )
    from app.schemas import InvitationResponse, UserCreate
    from app.utils.invitations import add_pending_invitations, record_invitation_response

    conn = db.connection()
    conn.exec_driver_sql("SET LOCAL search_path TO public")
    conn.exec_driver_sql("SET LOCAL lock_timeout = '5s'")
    conn.exec_driver_sql("SET LOCAL statement_timeout = '30s'")
    if password is not None:
        # Keep ownership and references stable from inspection through commit.
        conn.exec_driver_sql("""
            LOCK TABLE users, projects, collaboration_requests, deadline_extensions,
                       notifications, project_preferences IN SHARE ROW EXCLUSIVE MODE
        """)
    inspector = inspect(conn)
    if set(inspector.get_table_names(schema="public")) != set(Base.metadata.tables):
        raise ResetError("Unexpected public tables.")
    _verify_schema(conn, inspector, Base.metadata.sorted_tables)
    if conn.exec_driver_sql("""
        SELECT EXISTS (
            SELECT FROM pg_constraint WHERE contype = 'f'
            AND confrelid IN (SELECT oid FROM pg_class WHERE relnamespace = 'public'::regnamespace)
            AND conrelid NOT IN (SELECT oid FROM pg_class WHERE relnamespace = 'public'::regnamespace)
        ) OR EXISTS (
            SELECT FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
            WHERE c.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal
        )
    """).scalar_one():
        raise ResetError("Unexpected external references or triggers.")

    admin = db.get(User, 1)
    if not admin or admin.email != "dingtti@gmail.com" or not admin.is_super_admin:
        raise ResetError("Protected account identity mismatch.")
    users = {u.email: u for u in db.scalars(select(User).where(
        User.email.in_([a.email for a in ACCOUNTS])
    ))}
    if any(u.id <= 1 or u.is_super_admin for u in users.values()):
        raise ResetError("Protected demo identity.")
    ids = [u.id for u in users.values()]

    def manifest():
        return ",".join(str(users[a.email].id) if a.email in users else "0" for a in ACCOUNTS)

    projects = select(Project.id).where(Project.leader_id.in_(ids))
    scope = {Project: Project.leader_id.in_(ids)}
    for model in (CollaborationRequest, DeadlineExtension, ProjectPreference):
        scope[model] = model.project_id.in_(projects)
        if db.query(model).filter(scope[model], model.user_id.not_in(ids)).first():
            raise ResetError(f"Non-demo reference in {model.__tablename__}.")

    links = (
        (Notification.project_id, projects),
        (Notification.collaboration_request_id, select(CollaborationRequest.id).where(scope[CollaborationRequest])),
        (Notification.deadline_extension_id, select(DeadlineExtension.id).where(scope[DeadlineExtension])),
    )
    linked = or_(*(column.in_(target) for column, target in links))
    external = or_(*((column.is_not(None) & column.not_in(target)) for column, target in links))
    if db.query(Notification).filter(linked, or_(Notification.user_id.not_in(ids), external)).first():
        raise ResetError("Non-demo notification link.")
    scope[Notification] = Notification.user_id.in_(ids) & or_(
        linked, (Notification.project_id.is_(None) & Notification.collaboration_request_id.is_(None)
                 & Notification.deadline_extension_id.is_(None))
    )
    summary = {
        "demo_ids": manifest(), "users_to_restore": len(ids), "users_to_create": 5 - len(ids),
        "remove": {m.__tablename__: db.query(m).filter(condition).count() for m, condition in scope.items()},
    }
    if password is None:
        return summary
    pins = [int(value) for value in (approved_ids or "").split(",") if value.isdecimal()]
    if len(pins) != len(ACCOUNTS) or approved_ids != ",".join(map(str, pins)):
        raise ResetError("Review the current demo ID list before applying.")

    hasher = PasswordHash.recommended()
    for account, pin in zip(ACCOUNTS, pins, strict=True):
        profile = UserCreate(**vars(account), password=password)
        user = users.get(account.email)
        if user is None:
            # A zero is for first-time allocation. Only reclaim a previously
            # approved demo ID if both its address and ID are still vacant.
            if pin and (pin <= 1 or db.get(User, pin) is not None):
                raise ResetError("Reserved demo ID is occupied.")
            user = users[account.email] = User(id=pin or None, email=account.email)
        elif user.id != pin:
            raise ResetError("Review the current demo ID list before applying.")
        user.name, user.department, user.position = profile.name, profile.department, profile.position
        user.password_hash = hasher.hash(profile.password)
        db.add(user)
    db.flush()
    db.execute(delete(Notification).where(scope[Notification]).execution_options(synchronize_session=False))
    # Verified CASCADE constraints remove only the inspected project children.
    db.execute(delete(Project).where(scope[Project]))

    for spec in projects_for(today):
        project = Project(leader=users[spec.owner], title=spec.title, description=spec.description,
                          start_date=date.fromisoformat(spec.start_date), due_date=date.fromisoformat(spec.due_date))
        db.add(project)
        db.flush()
        add_pending_invitations(db, project, [users[email].id for email in spec.participants])
        db.flush()
        for invitation in project.collaboration_requests:
            record_invitation_response(db, invitation.id, invitation.user, InvitationResponse(status="accepted"))
            db.flush()
        project.is_completed = spec.completed
    db.flush()
    summary["restored_ids"] = manifest()
    return summary


def demo_password(url) -> str:
    password = os.environ["DEMO_PASSWORD"]
    if not password or password == url.password:
        raise ResetError("A separate demo login password is required.")
    return password


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    if os.getenv("APP_ENV") != "production":
        raise ResetError("Explicit production environment required.")
    from app.database import engine
    url = engine.url
    if (url.host != os.environ["DEMO_DB_HOST"] or url.port != 5432
            or url.query.get("sslmode") != "verify-full"):
        raise ResetError("Unexpected host, port or TLS mode.")
    with Session(engine) as db, db.begin():
        if not args.apply:
            db.connection().exec_driver_sql("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        identity = db.connection().exec_driver_sql(
            "SELECT current_database(), session_user, current_user, current_schema()"
        ).one()
        if tuple(identity) != ("dotogether", "dotogether_user", "dotogether_user", "public"):
            raise ResetError("Unexpected database identity.")
        result = reset(db, datetime.now(VANCOUVER).date(),
                       demo_password(url) if args.apply else None, os.getenv("DEMO_IDS"))
    print(json.dumps({"applied": args.apply, "database": "dotogether", **result}))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(str(exc) if isinstance(exc, ResetError) else f"Reset stopped ({type(exc).__name__}).", file=sys.stderr)
        sys.exit(1)
