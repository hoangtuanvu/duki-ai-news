"""Chat session & message models for the AI Agent Chatbot."""

import enum
import uuid
from sqlalchemy import Column, String, DateTime, Text, Enum, ForeignKey, Integer
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.sql import func
from app.database import Base


class ChatRole(str, enum.Enum):
    USER = "user"
    ASSISTANT = "assistant"
    SYSTEM = "system"


class ChatSession(Base):
    __tablename__ = "chat_sessions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    title = Column(String(500), default="New conversation")
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
    message_count = Column(Integer, default=0)
    # Metadata: last skill used, topics discussed, etc.
    metadata_ = Column("metadata", JSONB, default=dict)
    is_archived = Column(String(10), default="false")


class ChatMessage(Base):
    __tablename__ = "chat_messages"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    session_id = Column(
        UUID(as_uuid=True),
        ForeignKey("chat_sessions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    role = Column(Enum(ChatRole), nullable=False)
    content = Column(Text, nullable=False)
    # Which agent skill produced this (summarize, research, discover, trends, general)
    skill_used = Column(String(50))
    # Sources/articles referenced in the response
    references = Column(JSONB, default=list)
    # Token usage for AI responses
    token_usage = Column(JSONB)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
