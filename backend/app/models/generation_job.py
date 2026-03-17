import enum
import uuid
from sqlalchemy import Column, String, DateTime, Text, Float, Enum, ForeignKey
from sqlalchemy.dialects.postgresql import UUID, JSONB, ARRAY
from sqlalchemy.sql import func
from app.database import Base


class JobStatus(str, enum.Enum):
    PENDING = "pending"
    GENERATED = "generated"
    IN_REVIEW = "in_review"
    APPROVED = "approved"
    PUBLISHED = "published"
    REJECTED = "rejected"


class GenerationJob(Base):
    __tablename__ = "generation_jobs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    prompt = Column(Text)
    draft = Column(Text)
    status = Column(Enum(JobStatus), default=JobStatus.PENDING, index=True)
    editor_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=True)
    model = Column(String(64))
    temperature = Column(Float)
    source_article_ids = Column(ARRAY(UUID(as_uuid=True)))
    prompt_template = Column(String(128))
    token_usage = Column(JSONB)
    ai_watermark = Column(String(128))
    diff_from_draft = Column(Text)
    published_at = Column(DateTime(timezone=True))
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
