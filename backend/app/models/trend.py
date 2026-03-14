"""Trend detection model — tracks trending topics over time."""

import uuid
from sqlalchemy import Column, String, DateTime, Text, Float, Integer
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.sql import func
from app.database import Base


class Trend(Base):
    __tablename__ = "trends"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    topic = Column(String(200), nullable=False, index=True)
    # Normalised lower-case slug for dedup
    topic_slug = Column(String(200), nullable=False, index=True)
    score = Column(Float, default=0.0)
    article_count = Column(Integer, default=0)
    # Representative article IDs for this trend
    article_ids = Column(JSONB, default=list)
    # Brief AI-generated description of the trend
    description = Column(Text)
    # Time window
    window_start = Column(DateTime(timezone=True))
    window_end = Column(DateTime(timezone=True))
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    # Extra metadata (related entities, sentiment, etc.)
    metadata_ = Column("metadata", JSONB, default=dict)
