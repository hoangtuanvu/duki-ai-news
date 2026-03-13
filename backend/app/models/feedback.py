import uuid
import enum
from sqlalchemy import Column, String, DateTime, Text, Integer
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
from app.database import Base


class FeedbackCategory(str, enum.Enum):
    BUG = "bug"
    FEATURE = "feature"
    CONTENT = "content"
    UI = "ui"
    GENERAL = "general"


class Feedback(Base):
    __tablename__ = "feedback"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), nullable=True, index=True)  # NULL for anonymous
    category = Column(String(20), default=FeedbackCategory.GENERAL.value)
    subject = Column(String(255), nullable=False)
    body = Column(Text, nullable=False)
    rating = Column(Integer, nullable=True)  # 1-5 optional satisfaction rating
    page_url = Column(Text, nullable=True)  # which page the feedback was sent from
    created_at = Column(DateTime(timezone=True), server_default=func.now())
