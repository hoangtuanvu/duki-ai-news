import uuid
from sqlalchemy import Column, String, DateTime, ForeignKey, Integer
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
from app.database import Base


class UserArticleSeen(Base):
    __tablename__ = "user_article_seen"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    article_id = Column(
        UUID(as_uuid=True), ForeignKey("articles.id"), nullable=False, index=True
    )
    device = Column(String(32))
    method = Column(String(32))  # app, extension, read-catcher
    seen_at = Column(DateTime(timezone=True), server_default=func.now())
    dwell_seconds = Column(Integer)  # time spent reading (reported by client)
