from typing import TypedDict

from app import models, schemas


class DeadlinePermissions(TypedDict):
    deadline_extension_mode: schemas.DeadlineExtensionMode
    can_decide_deadline_requests: bool


def deadline_permissions(
    project: models.Project,
    *,
    is_owner: bool,
    is_team: bool,
    owner_position: str,
) -> DeadlinePermissions:
    # The caller must establish project access before deriving permissions.
    manager_team = is_team and owner_position == "manager"
    mode: schemas.DeadlineExtensionMode = "none"
    if not project.is_completed and project.due_date is not None:
        if is_owner or (is_team and not manager_team):
            mode = "direct"
        elif manager_team:
            mode = "request"
    return {
        "deadline_extension_mode": mode,
        "can_decide_deadline_requests": is_owner and manager_team and not project.is_completed,
    }
