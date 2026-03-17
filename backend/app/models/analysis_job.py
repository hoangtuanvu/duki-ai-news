import enum
import uuid
from sqlalchemy import (
    Column,
    String,
    DateTime,
    Text,
    Integer,
    Enum,
    ForeignKey,
    Boolean,
)
from sqlalchemy.dialects.postgresql import UUID, JSONB, ARRAY
from sqlalchemy.sql import func
from app.database import Base


class AnalysisStatus(str, enum.Enum):
    PENDING = "pending"
    FETCHING = "fetching"
    ANALYZING = "analyzing"
    COMPLETED = "completed"
    FAILED = "failed"


class AnalysisJob(Base):
    __tablename__ = "analysis_jobs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    title = Column(String(500))
    status = Column(Enum(AnalysisStatus), default=AnalysisStatus.PENDING, index=True)
    # Input: list of URLs or article IDs
    input_urls = Column(ARRAY(Text), default=[])
    input_article_ids = Column(ARRAY(UUID(as_uuid=True)), default=[])
    # Topic-based discovery — find articles from DB by keyword
    input_topic = Column(String(500))
    # Template used (e.g. "market", "competitor", "tech_review")
    template = Column(String(100))
    # Language code for AI responses (e.g. "en", "vi")
    language = Column(String(10), default="en", server_default="en", nullable=False)
    # Optional user instructions
    user_prompt = Column(Text)
    # Pipeline step results stored as JSON
    fetched_content = Column(JSONB)  # [{url, title, text, author, published_at}]
    entities = Column(JSONB)  # {people, organizations, locations, topics}
    analysis = Column(
        JSONB
    )  # {sentiment, importance_score, topic_category, key_claims}
    cross_references = Column(JSONB)  # [{claim, supporting, conflicting, verdict}]
    insights = Column(JSONB)  # {summary, key_takeaways, market_impact, ...}
    # Pipeline progress
    current_step = Column(String(50))
    steps_completed = Column(Integer, default=0)
    total_steps = Column(Integer, default=6)
    error_message = Column(Text)
    # Timing
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    completed_at = Column(DateTime(timezone=True))
    updated_at = Column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
