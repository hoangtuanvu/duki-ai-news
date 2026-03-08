"""Notification model — delivers AI news summaries and system messages to users."""

import uuid
import enum
from sqlalchemy import Column, String, DateTime, Text, Boolean
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
from app.database import Base


class NotificationType(str, enum.Enum):
    AI_NEWS_DIGEST = "ai_news_digest"
    SYSTEM = "system"
    USAGE_WARNING = "usage_warning"
    PLAN_UPDATE = "plan_update"
    WELCOME = "welcome"
    BREAKING_NEWS = "breaking_news"
    STREAK = "streak"
    RE_ENGAGEMENT = "re_engagement"


class Notification(Base):
    __tablename__ = "notifications"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    type = Column(String(50), default=NotificationType.SYSTEM.value)
    title = Column(String(500), nullable=False)
    body = Column(Text, nullable=True)
    is_read = Column(Boolean, default=False)
    action_url = Column(Text, nullable=True)  # Deep-link for click-through
    metadata_ = Column("metadata", Text, nullable=True)  # JSON string for extra data
    created_at = Column(DateTime(timezone=True), server_default=func.now())
