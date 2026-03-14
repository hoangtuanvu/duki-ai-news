"""Curated pool of externally-discovered source candidates.

Sources here are NOT yet in the user's `sources` table.  They come from:
  - A hand-curated seed list baked into discovery_service.CURATED_SOURCES
  - An optional weekly Celery task that validates / discovers new feeds

The discovery endpoint matches pool entries against the user's reading
interests and returns personalised recommendations.
"""

import uuid
from sqlalchemy import Column, Text, Boolean, Float, DateTime, String
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.sql import func
from app.database import Base


class SourcePool(Base):
    __tablename__ = "source_pool"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    url = Column(Text, nullable=False, unique=True)
    feed_url = Column(Text)
    name = Column(Text, nullable=False)
    description = Column(Text)
    topics = Column(JSONB, default=list)
    quality_score = Column(Float, default=0.70)
    language = Column(String(10), default="en")
    is_active = Column(Boolean, default=True)
    # True once the feed_url has returned HTTP 200 at least once
    verified = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    last_verified_at = Column(DateTime(timezone=True))
