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
        ForeignKey("users.id", ondelete="CASCADE"),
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
    topic_priorities = Column(JSONB, default=dict)  # {"AI": 3, "Finance": 2}

    # Computed interest profile (running average of engaged article embeddings)
    interest_embedding = Column(Vector(1536))
    embedding_sample_count = Column(Integer, default=0)  # how many articles contributed

    # Feed settings
    personalization_enabled = Column(Boolean, default=True)
    min_trust_score = Column(Float, default=0.0)
    prefer_streaming = Column(Boolean, default=True)
    preferred_summary_language = Column(String, nullable=True, default=None)

    # Preference Graph v1 (2026-04)
    objective = Column(String(64), nullable=True)
    preferred_depth = Column(String(32), nullable=True)
    trust_sensitivity = Column(Float, nullable=False, default=0.5)
    reading_time_budget = Column(Integer, nullable=False, default=5)
    preferred_topics_v2 = Column(JSONB, nullable=False, default=list)

    # Reading preferences (synced from client)
    font_size = Column(String, default="medium")  # small | medium | large
    content_density = Column(
        String, default="comfortable"
    )  # compact | comfortable | spacious
    feed_layout = Column(String, default="card")  # card | list | magazine
    auto_mark_read_seconds = Column(Integer, default=0)  # 0 = disabled
    summary_length_pref = Column(
        String, default="standard"
    )  # brief | standard | detailed
    highlight_keywords = Column(ARRAY(String), default=[])  # max 20
    daily_reading_goal = Column(Integer, default=0)  # 0 = disabled

    # Email notification preferences
    email_digest_enabled = Column(Boolean, default=True)
    email_digest_hour = Column(
        Integer, default=7
    )  # UTC hour (0-23) to send daily digest
    email_breaking_news_enabled = Column(Boolean, default=False)
    email_streak_alerts_enabled = Column(Boolean, default=True)
    email_weekly_report_enabled = Column(Boolean, default=False)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
