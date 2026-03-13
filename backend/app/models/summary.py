import enum
import uuid
from sqlalchemy import Column, String, DateTime, Text, Float, Enum, ForeignKey, Integer
from sqlalchemy.dialects.postgresql import UUID, JSONB, ARRAY
from sqlalchemy.sql import func
from app.database import Base


class SummaryAngle(str, enum.Enum):
    SUMMARY = "summary"
    CONTEXT = "context"
    IMPLICATIONS = "implications"
    COUNTERPOINT = "counterpoint"


class Summary(Base):
    __tablename__ = "summaries"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    article_id = Column(
        UUID(as_uuid=True), ForeignKey("articles.id"), nullable=False, index=True
    )
    angle = Column(Enum(SummaryAngle), nullable=False)
    language = Column(String(10), default="en")
    text = Column(Text, nullable=False)
    model = Column(String(64))
    prompt_template = Column(String(128))
    token_usage = Column(JSONB)
    source_offsets = Column(ARRAY(Integer))
    confidence = Column(Float)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
