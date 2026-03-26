import uuid
from sqlalchemy import (
    Column,
    String,
    DateTime,
    Text,
    Boolean,
    Float,
    Integer,
    ForeignKey,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
from app.database import Base


class Source(Base):
    __tablename__ = "sources"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id"), nullable=True, index=True
    )
    url = Column(Text, nullable=False, unique=True)
    feed_url = Column(Text)
    name = Column(Text)
    health_score = Column(Float, default=1.0)
    fetch_success_rate = Column(Float, default=1.0)
    last_fetched_at = Column(DateTime(timezone=True))
    last_success_at = Column(DateTime(timezone=True))
    error_count = Column(Integer, default=0)
    fetch_interval_minutes = Column(
        Integer, nullable=True
    )  # Per-source override; null = use global default
    paywall_flag = Column(Boolean, default=False)
    is_active = Column(Boolean, default=True)
    # ── Editorial trust dimensions (product strategy: political/ownership transparency) ──
    political_lean = Column(String(20), nullable=True)   # left, center-left, center, center-right, right, unknown
    ownership_type = Column(String(20), nullable=True)   # independent, corporate, state-funded, nonprofit, unknown
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
