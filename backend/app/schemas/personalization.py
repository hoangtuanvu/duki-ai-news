from pydantic import BaseModel, Field
from typing import Optional
from typing import Literal


class UserPreferenceResponse(BaseModel):
    preferred_topics: list[str] = []
    blocked_topics: list[str] = []
    preferred_source_ids: list[str] = []
    blocked_source_ids: list[str] = []
    personalization_enabled: bool = True
    min_trust_score: float = 0.0
    prefer_streaming: bool = False
    preferred_summary_language: str = "en"

    class Config:
        from_attributes = True


class UserPreferenceUpdate(BaseModel):
    preferred_topics: Optional[list[str]] = None
    blocked_topics: Optional[list[str]] = None
    preferred_source_ids: Optional[list[str]] = None
    blocked_source_ids: Optional[list[str]] = None
    personalization_enabled: Optional[bool] = None
    min_trust_score: Optional[float] = Field(None, ge=0.0, le=1.0)
    prefer_streaming: Optional[bool] = None
    preferred_summary_language: Optional[str] = None


class DwellTimeReport(BaseModel):
    article_id: str
    dwell_seconds: int = Field(..., ge=1, le=7200)


class PersonalizationFeedbackRequest(BaseModel):
    article_id: str
    action: Literal["more_like_this", "less_like_this", "hide_source"]
