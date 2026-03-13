import uuid
from sqlalchemy import Column, String, DateTime, Float, Boolean, ForeignKey, Integer
from sqlalchemy.dialects.postgresql import UUID, JSONB, ARRAY
from sqlalchemy.sql import func
from pgvector.sqlalchemy import Vector
from app.database import Base


class UserPreference(Base):
    __tablename__ = "user_preferences"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id"),
        nullable=False,
        unique=True,
        index=True,
    )

    # Explicit preferences set by user
    preferred_topics = Column(
        ARRAY(String), default=[]
    )  # e.g. ["AI", "Climate", "Finance"]
    blocked_topics = Column(ARRAY(String), default=[])
    preferred_source_ids = Column(ARRAY(UUID(as_uuid=True)), default=[])
    blocked_source_ids = Column(ARRAY(UUID(as_uuid=True)), default=[])

    # Computed interest profile (running average of engaged article embeddings)
    interest_embedding = Column(Vector(1536))
    embedding_sample_count = Column(Integer, default=0)  # how many articles contributed

    # Feed settings
    personalization_enabled = Column(Boolean, default=True)
    min_trust_score = Column(Float, default=0.0)
    prefer_streaming = Column(Boolean, default=False)
    preferred_summary_language = Column(String, default="en")

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
