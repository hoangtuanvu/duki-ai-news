from pydantic import BaseModel, Field
from typing import Optional
from typing import Literal


class UserPreferenceResponse(BaseModel):
    preferred_topics: list[str] = []
    blocked_topics: list[str] = []
    preferred_source_ids: list[str] = []
    blocked_source_ids: list[str] = []
    topic_priorities: dict[str, int] = {}
    personalization_enabled: bool = True
    min_trust_score: float = 0.0
    prefer_streaming: bool = False
    preferred_summary_language: Optional[str] = None
    font_size: str = "medium"
    content_density: str = "comfortable"
    feed_layout: str = "card"
    auto_mark_read_seconds: int = 0
    summary_length_pref: str = "standard"
    highlight_keywords: list[str] = []
    daily_reading_goal: int = 0
    # Email notification preferences
    email_digest_enabled: bool = True
    email_digest_hour: int = 7
    email_breaking_news_enabled: bool = False
    email_streak_alerts_enabled: bool = True
    email_weekly_report_enabled: bool = False

    class Config:
        from_attributes = True


class UserPreferenceUpdate(BaseModel):
    preferred_topics: Optional[list[str]] = None
    blocked_topics: Optional[list[str]] = None
    preferred_source_ids: Optional[list[str]] = None
    blocked_source_ids: Optional[list[str]] = None
    topic_priorities: Optional[dict[str, int]] = None
    personalization_enabled: Optional[bool] = None
    min_trust_score: Optional[float] = Field(None, ge=0.0, le=1.0)
    prefer_streaming: Optional[bool] = None
    preferred_summary_language: Optional[str] = None
    font_size: Optional[str] = None
    content_density: Optional[str] = None
    feed_layout: Optional[str] = None
    auto_mark_read_seconds: Optional[int] = Field(None, ge=0, le=300)
    summary_length_pref: Optional[str] = None
    highlight_keywords: Optional[list[str]] = None
    daily_reading_goal: Optional[int] = Field(None, ge=0, le=100)
    # Email notification preferences
    email_digest_enabled: Optional[bool] = None
    email_digest_hour: Optional[int] = Field(None, ge=0, le=23)
    email_breaking_news_enabled: Optional[bool] = None
    email_streak_alerts_enabled: Optional[bool] = None
    email_weekly_report_enabled: Optional[bool] = None


class DwellTimeReport(BaseModel):
    article_id: str
    dwell_seconds: int = Field(..., ge=1, le=7200)


class PersonalizationFeedbackRequest(BaseModel):
    article_id: str
    action: Literal["more_like_this", "less_like_this", "hide_source"]


class SuggestedSourceItem(BaseModel):
    id: str
    name: Optional[str] = None
    url: str
    health_score: Optional[float] = None
    matched_topics: list[str]
    article_count: int


class SuggestedSourcesResponse(BaseModel):
    suggestions: list[SuggestedSourceItem]
    based_on_topics: list[str]


class OnboardingIntentRequest(BaseModel):
    interests: list[str] = Field(default_factory=list, max_length=20)
    purpose: Literal[
        "daily_work",
        "investing",
        "research",
        "learning",
        "startup_ideas",
    ]
    time_budget_minutes: int = Field(..., ge=3, le=30)


class OnboardingIntentResponse(BaseModel):
    saved: bool
    interests: list[str]
    purpose: str
    time_budget_minutes: int
