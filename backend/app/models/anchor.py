import uuid
from sqlalchemy import Column, String, DateTime, Text, Float, ForeignKey, Integer
from sqlalchemy.dialects.postgresql import UUID, ARRAY
from sqlalchemy.sql import func
from app.database import Base


class Anchor(Base):
    __tablename__ = "anchors"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    summary_id = Column(
        UUID(as_uuid=True), ForeignKey("summaries.id"), nullable=False, index=True
    )
    sentence_index = Column(Integer)
    source_offsets = Column(ARRAY(Integer))
    snippet = Column(Text)
    confidence = Column(Float)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
