import enum
import uuid
from sqlalchemy import (
    Column,
    Index,
    String,
    DateTime,
    Text,
    Boolean,
    Float,
    Enum,
    ForeignKey,
    Integer,
)
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.sql import func
from pgvector.sqlalchemy import Vector
from app.database import Base


class ArticleStatus(str, enum.Enum):
    PENDING = "pending"
    READY = "ready"
    FLAGGED = "flagged"
    REMOVED = "removed"


class Article(Base):
    __tablename__ = "articles"
    __table_args__ = (
        # Composite indexes for common feed queries
        Index("ix_articles_feed", "is_deleted", "status", "ingested_at"),
        Index("ix_articles_source_ingested", "source_id", "ingested_at"),
        Index("ix_articles_trust_ingested", "trust_score", "ingested_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    source_id = Column(
        UUID(as_uuid=True), ForeignKey("sources.id"), nullable=False, index=True
    )
    url = Column(Text, nullable=False, unique=True, index=True)
    canonical_url = Column(Text, index=True)
    content_hash = Column(String(64), index=True)
    embedding = Column(Vector(1536))
    title = Column(Text)
    author = Column(Text)
    published_at = Column(DateTime(timezone=True), index=True)
    ingested_at = Column(DateTime(timezone=True), server_default=func.now())
    snapshot_path = Column(Text)
    plaintext = Column(Text)
    status = Column(Enum(ArticleStatus), default=ArticleStatus.PENDING, index=True)
    trust_score = Column(Float)
    metadata_ = Column("metadata", JSONB)
    topics = Column(JSONB)  # AI-extracted topics, e.g. ["AI", "Robotics", "Healthcare"]
    is_paywalled = Column(Boolean, default=False)
    is_deleted = Column(Boolean, default=False)
