from pydantic_settings import BaseSettings
from typing import Optional


class Settings(BaseSettings):
    """Application settings."""

    # App
    APP_NAME: str = "Duki AI News"
    ENVIRONMENT: str = "development"
    DEBUG: bool = True

    # Database
    DATABASE_URL: str = (
        "postgresql+asyncpg://dukinews:dev_password_change_me@localhost:5433/dukinews"
    )

    # Redis
    REDIS_URL: str = "redis://localhost:6379"

    # JWT
    SECRET_KEY: str = "your-secret-key-change-in-production-use-openssl-rand-hex-32"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    # OpenAI
    OPENAI_API_KEY: str = ""
    OPENAI_MODEL: str = "gpt-4-turbo"
    OPENAI_EMBEDDING_MODEL: str = "text-embedding-3-large"
    SUMMARY_CACHE_VERSION: str = "2026-03"
    EMBEDDING_DIM: int = 1536

    # S3/MinIO Storage (for article snapshots)
    S3_ENDPOINT: str = "http://localhost:9000"
    S3_ACCESS_KEY: str = "minioadmin"
    S3_SECRET_KEY: str = "minioadmin"
    S3_BUCKET: str = "duki-news"
    S3_REGION: str = "us-east-1"

    # Google OAuth
    GOOGLE_CLIENT_ID: str = ""
    GOOGLE_CLIENT_SECRET: str = ""
    GOOGLE_REDIRECT_URI: str = "http://localhost:5173/auth/google/callback"

    # Gmail API (preferred over SMTP — set GMAIL_REFRESH_TOKEN to enable)
    # Run scripts/get_gmail_token.py once to obtain the refresh token.
    GMAIL_REFRESH_TOKEN: str = ""

    # Email verification
    # SMTP is used as fallback when GMAIL_REFRESH_TOKEN is not set.
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM: str = "noreply@dukinews.com"
    EMAIL_VERIFICATION_ENABLED: bool = False

    # LemonSqueezy
    LEMONSQUEEZY_API_KEY: str = ""
    LEMONSQUEEZY_STORE_ID: str = ""
    LEMONSQUEEZY_WEBHOOK_SECRET: str = ""
    LEMONSQUEEZY_PRO_VARIANT_ID: str = ""
    LEMONSQUEEZY_ENTERPRISE_VARIANT_ID: str = ""

    # Frontend URL (for email links, OAuth redirects)
    FRONTEND_URL: str = "http://localhost:5173"

    # Bloom filter settings
    BLOOM_CAPACITY: int = 1_000_000
    BLOOM_ERROR_RATE: float = 0.001

    # Ingestion
    INGESTION_INTERVAL_MINUTES: int = 5
    SNAPSHOT_RETENTION_DAYS: int = 90

    # Celery
    CELERY_BROKER_URL: Optional[str] = None  # Falls back to REDIS_URL

    # AI usage limits per plan (per month) — used as free monthly credit grant
    AI_LIMIT_FREE: int = 100
    AI_LIMIT_PRO: int = 500
    AI_LIMIT_ENTERPRISE: int = 999999

    # Credit costs per AI action
    CREDIT_COST_SUMMARY: int = 1
    CREDIT_COST_QA: int = 1
    CREDIT_COST_NEWSFORGE: int = 5
    CREDIT_COST_SMART_DIGEST: int = 3

    # Free monthly credit grant (auto-refilled)
    FREE_MONTHLY_CREDITS: int = 50

    # Credit packages (LemonSqueezy variant IDs configured per package)
    CREDIT_PACKAGE_SMALL: int = 100  # e.g. $2.99
    CREDIT_PACKAGE_MEDIUM: int = 500  # e.g. $9.99
    CREDIT_PACKAGE_LARGE: int = 2000  # e.g. $29.99
    LEMONSQUEEZY_CREDITS_SMALL_VARIANT_ID: str = ""
    LEMONSQUEEZY_CREDITS_MEDIUM_VARIANT_ID: str = ""
    LEMONSQUEEZY_CREDITS_LARGE_VARIANT_ID: str = ""

    # Auto-fetch interval (minutes)
    AUTO_FETCH_INTERVAL_MINUTES: int = 30

    # Retention loop schedule (UTC)
    RETENTION_WEEKLY_DIGEST_HOUR: int = 11
    RETENTION_WEEKLY_DIGEST_MINUTE: int = 0
    RETENTION_WEEKLY_DIGEST_DAY: str = "1"  # Monday

    # Preference Graph feature flag (set false to disable ranking signals)
    PREFERENCE_GRAPH_ENABLED: bool = True

    # Analytics write key (Segment / PostHog — optional; frontend uses this via env)
    ANALYTICS_WRITE_KEY: str = ""

    # Admin setup key — set this env var to promote a user to admin via the API.
    # Defaults to a random key on startup, so set it explicitly in .env for predictability.
    ADMIN_SETUP_KEY: str = "change-me-admin-setup-key"

    # Q&A AI usage (separate from summary usage)
    QA_LIMIT_FREE: int = 100
    QA_LIMIT_PRO: int = 500
    QA_LIMIT_ENTERPRISE: int = 999999

    class Config:
        env_file = ".env"
        case_sensitive = True


settings = Settings()
