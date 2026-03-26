import uuid
import enum
from datetime import datetime
from sqlalchemy import Column, String, DateTime, Text, Boolean, Integer
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
from app.database import Base


class PlanTier(str, enum.Enum):
    FREE = "free"
    PRO = "pro"
    ENTERPRISE = "enterprise"


class AuthProvider(str, enum.Enum):
    LOCAL = "local"
    GOOGLE = "google"


class User(Base):
    __tablename__ = "users"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email = Column(String(255), unique=True, nullable=False, index=True)
    password_hash = Column(String(255), nullable=True)  # nullable for OAuth users
    name = Column(String(255), nullable=True)
    is_admin = Column(Boolean, default=False)
    onboarding_completed = Column(Boolean, default=False)

    # Authentication
    auth_provider = Column(String(20), default=AuthProvider.LOCAL.value)
    google_id = Column(String(255), unique=True, nullable=True, index=True)
    avatar_url = Column(Text, nullable=True)
    email_verified = Column(Boolean, default=False)
    email_verification_token = Column(String(255), nullable=True)
    email_verification_expires = Column(DateTime(timezone=True), nullable=True)

    # Business account verification
    is_business_account = Column(Boolean, default=False)
    business_verified = Column(Boolean, default=False)
    business_domain = Column(String(255), nullable=True)
    business_verification_token = Column(String(255), nullable=True)
    business_verification_expires = Column(DateTime(timezone=True), nullable=True)

    # Pricing plan
    plan = Column(String(20), default=PlanTier.FREE.value)

    # Credits-based usage
    credits_balance = Column(Integer, default=100)

    # AI usage tracking (resets monthly — kept for backwards compat / analytics)
    ai_usage_count = Column(Integer, default=0)
    ai_usage_reset_at = Column(DateTime(timezone=True), nullable=True)

    # Q&A usage tracking (separate from summary, resets monthly)
    qa_usage_count = Column(Integer, default=0)
    qa_usage_reset_at = Column(DateTime(timezone=True), nullable=True)

    # LemonSqueezy subscription
    lemon_customer_id = Column(String(255), nullable=True)
    lemon_subscription_id = Column(String(255), nullable=True)
    lemon_subscription_status = Column(String(50), nullable=True)

    # User preferences
    locale = Column(String(10), default="en")
    theme = Column(String(10), default="system")  # light, dark, system

    # Referral system (PLG growth)
    referral_code = Column(String(20), nullable=True, unique=True, index=True)
    referred_by_id = Column(UUID(as_uuid=True), nullable=True)  # user_id of referrer
    referral_count = Column(Integer, default=0)  # how many users this user referred

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
