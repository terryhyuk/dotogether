from fastapi import FastAPI, Request
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.database import engine, Base
from app.routers import users, projects, collaborations, deadline, auth, events, notifications

Base.metadata.create_all(bind=engine)

app = FastAPI(title="DoTogether API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(users.router)
app.include_router(projects.router)
app.include_router(collaborations.router)
app.include_router(deadline.router)
app.include_router(auth.router)
app.include_router(events.router)
app.include_router(notifications.router)


@app.exception_handler(RequestValidationError)
async def handle_request_validation(request: Request, error: RequestValidationError):
    if request.scope.get("endpoint") in (users.signup, auth.login):
        # Authentication validation errors can contain submitted passwords.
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
