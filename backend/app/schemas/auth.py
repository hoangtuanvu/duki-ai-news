from pydantic import BaseModel, Field
from typing import Optional
from datetime import datetime


class UserCreate(BaseModel):
    email: str = Field(..., max_length=255)
    password: str = Field(..., min_length=8)
    name: Optional[str] = None


class UserLogin(BaseModel):
    email: str
    password: str


class GoogleAuthRequest(BaseModel):
    code: str  # OAuth authorization code
    redirect_uri: Optional[str] = None
    referral_code: Optional[str] = (
        None  # Pending referral code to apply at registration
    )


class UserResponse(BaseModel):
    id: str
    email: str
    name: Optional[str]
    is_admin: bool = False
    onboarding_completed: bool = False
    plan: str = "free"
    ai_usage_count: int = 0
    qa_usage_count: int = 0
    auth_provider: str = "local"
    avatar_url: Optional[str] = None
    email_verified: bool = False
    locale: str = "en"
    theme: str = "system"
    created_at: datetime

    class Config:
        from_attributes = True


class UserProfileUpdate(BaseModel):
    name: Optional[str] = None
    email: Optional[str] = None
    locale: Optional[str] = None
    theme: Optional[str] = None


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"


class OnboardingRequest(BaseModel):
    preferred_topics: list[str] = Field(default_factory=list)
    blocked_topics: list[str] = Field(default_factory=list)


class PasswordResetRequest(BaseModel):
    email: str


class PasswordResetConfirm(BaseModel):
    token: str
    new_password: str = Field(..., min_length=8)


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str = Field(..., min_length=8)


class RefreshTokenRequest(BaseModel):
    refresh_token: str
