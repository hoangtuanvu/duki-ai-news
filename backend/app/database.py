from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import declarative_base
from sqlalchemy import text
from app.config import settings
import logging

logger = logging.getLogger(__name__)

engine = create_async_engine(
    settings.DATABASE_URL,
    echo=settings.DEBUG,
    future=True,
    # Explicit pool settings prevent connection exhaustion under load.
    # asyncpg uses a min_size/max_size pool internally; SQLAlchemy pool_size
    # controls the number of persistent connections kept alive.
    pool_size=10,
    max_overflow=20,
    pool_pre_ping=True,  # Detect stale connections before handing them out
    pool_recycle=1800,  # Recycle connections every 30 min to avoid timeout kills
)

AsyncSessionLocal = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,
)

Base = declarative_base()


async def get_db() -> AsyncSession:
    """Dependency to get database session."""
    async with AsyncSessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise


async def init_db():
    """Initialize database — create pgvector extension and all tables."""
    async with engine.begin() as conn:
        await conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        await conn.run_sync(Base.metadata.create_all)
        # Add columns that create_all won't add to existing tables
        # NOTE: New schema changes should prefer explicit SQL files in
        # backend/migrations/ to keep production rollout deterministic.
        # Runtime ALTERs below are legacy compatibility steps.
        alter_statements = [
            "ALTER TABLE sources ADD COLUMN IF NOT EXISTS fetch_interval_minutes INTEGER",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider VARCHAR(20) DEFAULT 'local'",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id VARCHAR(255)",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN DEFAULT FALSE",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verification_token VARCHAR(255)",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verification_expires TIMESTAMPTZ",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS qa_usage_count INTEGER DEFAULT 0",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS qa_usage_reset_at TIMESTAMPTZ",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS lemon_customer_id VARCHAR(255)",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS lemon_subscription_id VARCHAR(255)",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS lemon_subscription_status VARCHAR(50)",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS locale VARCHAR(10) DEFAULT 'en'",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS theme VARCHAR(10) DEFAULT 'system'",
            # Make password_hash nullable for OAuth users
            "ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL",
            # Notification action_url for deep links
            "ALTER TABLE notifications ADD COLUMN IF NOT EXISTS action_url TEXT",
            # Composite indexes for optimized feed queries
            "CREATE INDEX IF NOT EXISTS ix_articles_feed ON articles (is_deleted, status, ingested_at)",
            "CREATE INDEX IF NOT EXISTS ix_articles_source_ingested ON articles (source_id, ingested_at)",
            "CREATE INDEX IF NOT EXISTS ix_articles_trust_ingested ON articles (trust_score, ingested_at)",
            # User-seen composite index
            "CREATE UNIQUE INDEX IF NOT EXISTS ix_user_article_seen_unique ON user_article_seen (user_id, article_id)",
            # Summary language preference (2026-03-13)
            "ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS preferred_summary_language VARCHAR",
            # Remove old DEFAULT 'en' so new rows get NULL (let frontend fall back to i18n language)
            "ALTER TABLE user_preferences ALTER COLUMN preferred_summary_language SET DEFAULT NULL",
            # Clear implicit 'en' default for users who never explicitly changed it
            "UPDATE user_preferences SET preferred_summary_language = NULL WHERE preferred_summary_language = 'en'",
            # Summary language column (2026-03-13)
            "ALTER TABLE summaries ADD COLUMN IF NOT EXISTS language VARCHAR(10) DEFAULT 'en'",
            "ALTER TABLE summaries ADD COLUMN IF NOT EXISTS prompt_template VARCHAR(128)",
            # Business account verification columns
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS is_business_account BOOLEAN DEFAULT FALSE",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS business_verified BOOLEAN DEFAULT FALSE",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS business_domain VARCHAR(255)",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS business_verification_token VARCHAR(255)",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS business_verification_expires TIMESTAMPTZ",
            # Feedback table — allow anonymous submissions
            "ALTER TABLE feedback ALTER COLUMN user_id DROP NOT NULL",
            # Credits-based pricing columns
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS credits_balance INTEGER DEFAULT 0",
            # Newcomer onboarding flag (2026-03-15)
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS onboarding_completed BOOLEAN DEFAULT FALSE",
            # Reading preference columns (2026-03-14)
            "ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS font_size VARCHAR DEFAULT 'medium'",
            "ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS content_density VARCHAR DEFAULT 'comfortable'",
            "ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS feed_layout VARCHAR DEFAULT 'card'",
            "ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS auto_mark_read_seconds INTEGER DEFAULT 0",
            "ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS summary_length_pref VARCHAR DEFAULT 'standard'",
            "ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS highlight_keywords VARCHAR[] DEFAULT '{}'",
            "ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS daily_reading_goal INTEGER DEFAULT 0",
            # Agent Chatbot — chat_sessions & chat_messages tables (created by create_all)
            # Trends table (created by create_all)
            # Indexes for chat performance
            "CREATE INDEX IF NOT EXISTS ix_chat_sessions_user ON chat_sessions (user_id, updated_at DESC)",
            "CREATE INDEX IF NOT EXISTS ix_chat_messages_session ON chat_messages (session_id, created_at)",
            "CREATE INDEX IF NOT EXISTS ix_trends_score ON trends (score DESC)",
            # Reasoning Agent — analysis_jobs table (created by create_all)
            "CREATE INDEX IF NOT EXISTS ix_analysis_jobs_user ON analysis_jobs (user_id, created_at DESC)",
            "CREATE INDEX IF NOT EXISTS ix_analysis_jobs_status ON analysis_jobs (status)",
            # Reasoning Agent — new columns for topic, template, cross-references
            "ALTER TABLE analysis_jobs ADD COLUMN IF NOT EXISTS input_topic VARCHAR(500)",
            "ALTER TABLE analysis_jobs ADD COLUMN IF NOT EXISTS template VARCHAR(100)",
            "ALTER TABLE analysis_jobs ADD COLUMN IF NOT EXISTS cross_references JSONB",
            # Performance indexes — generation_jobs, notifications, articles date range
            "CREATE INDEX IF NOT EXISTS ix_generation_jobs_user ON generation_jobs (user_id, created_at DESC)",
            "CREATE INDEX IF NOT EXISTS ix_notifications_user ON notifications (user_id, created_at DESC)",
            "CREATE INDEX IF NOT EXISTS ix_articles_published ON articles (published_at DESC)",
        ]
        for stmt in alter_statements:
            try:
                await conn.execute(text(stmt))
            except Exception as exc:
                # Log at DEBUG — most failures are benign "column already exists"
                # but surfacing them helps diagnose genuine migration errors.
                logger.debug(
                    "Migration step skipped (%s): %s", type(exc).__name__, stmt
                )
