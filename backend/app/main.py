from fastapi import FastAPI, Request
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from sqlalchemy import inspect

from app.database import engine, Base
from app.routers import users, projects, collaborations, deadline, auth, events, notifications, admin
from app.settings import production, cors_origins

# Existing installations receive new tables through their approved migrations.
# Keep create_all as the first-run convenience for an empty development database,
# but do not silently create versioned tables on an established database.
if not production:
    if inspect(engine).has_table("projects"):
        Base.metadata.create_all(
            bind=engine,
            tables=[table for table in Base.metadata.sorted_tables if table.name not in {"project_preferences", "admin_deletion_audit"}],
        )
    else:
        Base.metadata.create_all(bind=engine)

app = FastAPI(
    title="DoTogether API",
    version="0.1.0",
    openapi_url=None if production else "/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins() if production else ["*"],
    allow_credentials=not production,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"] if production else ["*"],
    allow_headers=["Authorization", "Content-Type"] if production else ["*"],
)

app.include_router(users.router)
app.include_router(projects.router)
app.include_router(collaborations.router)
app.include_router(deadline.router)
app.include_router(auth.router)
app.include_router(events.router)
app.include_router(notifications.router)
app.include_router(admin.router)


@app.exception_handler(RequestValidationError)
async def handle_request_validation(request: Request, error: RequestValidationError):
    if request.scope.get("endpoint") in (users.signup, auth.login, admin.confirm_deletion):
        # Validation errors for password-bearing requests can contain submitted secrets.
        return JSONResponse(
            status_code=422,
            content={"detail": [
                {key: item[key] for key in ("loc", "type", "msg")}
                for item in error.errors()
            ]},
        )
    return await request_validation_exception_handler(request, error)


@app.get("/health", tags=["System"])
def health_check():
    return {"status": "ok"}
