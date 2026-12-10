from datetime import datetime, date
from sqlalchemy import (
    String, Text, Date, DateTime, Boolean,
    ForeignKey, CheckConstraint, Index, func, false, text
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base


class User(Base):
    __tablename__ = "users"

    __table_args__ = (
        CheckConstraint(
            "position IN ('employee', 'manager')",
            name="users_position_check"
        ),
        Index("uq_users_super_admin", "is_super_admin", unique=True, postgresql_where=text("is_super_admin")),
    )

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    department: Mapped[str] = mapped_column(String(100), nullable=False)
    position: Mapped[str] = mapped_column(String(20), nullable=False)
    is_super_admin: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=false())

    # Relationships
    led_projects: Mapped[list["Project"]] = relationship("Project", back_populates="leader")
    collaboration_requests: Mapped[list["CollaborationRequest"]] = relationship("CollaborationRequest", back_populates="user")
    deadline_extensions: Mapped[list["DeadlineExtension"]] = relationship("DeadlineExtension", back_populates="user", cascade="all, delete-orphan")
    notifications: Mapped[list["Notification"]] = relationship("Notification", back_populates="user", cascade="all, delete-orphan")


class Project(Base):
    __tablename__ = "projects"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    leader_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    start_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    is_completed: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=false())

    # Relationships
    leader: Mapped["User"] = relationship("User", back_populates="led_projects")
    collaboration_requests: Mapped[list["CollaborationRequest"]] = relationship("CollaborationRequest", back_populates="project", cascade="all, delete-orphan")
    deadline_extensions: Mapped[list["DeadlineExtension"]] = relationship("DeadlineExtension", back_populates="project", cascade="all, delete-orphan")
    notifications: Mapped[list["Notification"]] = relationship("Notification", back_populates="project", passive_deletes=True)


class CollaborationRequest(Base):
    __tablename__ = "collaboration_requests"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    invited_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="pending", nullable=False)
    role: Mapped[str] = mapped_column(String(20), default="editor", nullable=False)

    # Relationships
    project: Mapped["Project"] = relationship("Project", back_populates="collaboration_requests")
    user: Mapped["User"] = relationship("User", back_populates="collaboration_requests")


class DeadlineExtension(Base):
    __tablename__ = "deadline_extensions"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="pending", nullable=False)
    requested_due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Relationships
    project: Mapped["Project"] = relationship("Project", back_populates="deadline_extensions")
    user: Mapped["User"] = relationship("User", back_populates="deadline_extensions")


class Notification(Base):
    __tablename__ = "notifications"
    __table_args__ = (
        CheckConstraint(
            "collaboration_request_id IS NULL OR deadline_extension_id IS NULL",
            name="notifications_one_request_check",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    project_id: Mapped[int | None] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"), nullable=True)
    is_read: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=false())
    type: Mapped[str] = mapped_column(String(50), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    info: Mapped[str] = mapped_column(Text, nullable=False)

    collaboration_request_id: Mapped[int | None] = mapped_column(
        ForeignKey("collaboration_requests.id", ondelete="SET NULL"), nullable=True,
    )
    deadline_extension_id: Mapped[int | None] = mapped_column(
        ForeignKey("deadline_extensions.id", ondelete="SET NULL"), nullable=True,
    )
    event_data: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True), nullable=True)

    # Relationships
    user: Mapped["User"] = relationship("User", back_populates="notifications")
    project: Mapped["Project | None"] = relationship("Project", back_populates="notifications")

class ProjectPreference(Base):
    __tablename__ = "project_preferences"
    __table_args__ = (
        CheckConstraint("color ~ '^#[0-9A-F]{6}$'", name="project_preferences_color_check"),
    )

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True)
    color: Mapped[str] = mapped_column(String(7), nullable=False)


class AdminDeletionAudit(Base):
    __tablename__ = "admin_deletion_audit"

    id: Mapped[int] = mapped_column(primary_key=True)
    actor_user_id: Mapped[int] = mapped_column(nullable=False)
    impact: Mapped[dict] = mapped_column(JSONB, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
