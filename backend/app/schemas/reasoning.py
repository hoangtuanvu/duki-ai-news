from datetime import datetime
from typing import Optional
from pydantic import BaseModel, Field, ConfigDict
from uuid import UUID


class AnalysisCreateRequest(BaseModel):
    """Request to create a new analysis job."""

    urls: list[str] = Field(default_factory=list, max_length=10)
    article_ids: list[UUID] = Field(default_factory=list, max_length=20)
    topic: Optional[str] = Field(None, max_length=500)
    template: Optional[str] = Field(None, max_length=100)
    prompt: Optional[str] = Field(None, max_length=1000)
    language: str = Field("en", max_length=10)


class AnalysisEntities(BaseModel):
    people: list[str] = Field(default_factory=list)
    organizations: list[str] = Field(default_factory=list)
    locations: list[str] = Field(default_factory=list)
    topics: list[str] = Field(default_factory=list)


class AnalysisInsights(BaseModel):
    title: str = ""
    executive_summary: str = ""
    key_takeaways: list[str] = Field(default_factory=list)
    market_impact: str = ""
    technology_implications: str = ""
    recommendations: list[str] = Field(default_factory=list)
    confidence_score: float = 0.0


class CrossReference(BaseModel):
    claim: str = ""
    sources_supporting: list[str] = Field(default_factory=list)
    sources_conflicting: list[str] = Field(default_factory=list)
    verdict: str = ""
    confidence: float = 0.0


class ContentItem(BaseModel):
    url: str = ""
    title: str = ""
    author: str = ""
    published_at: str = ""
    hostname: str = ""


class ContentAnalysis(BaseModel):
    url: str = ""
    title: str = ""
    topic_category: str = ""
    sentiment: str = ""
    importance_score: float = 0.0
    key_claims: list[str] = Field(default_factory=list)


class AnalysisJobResponse(BaseModel):
    id: UUID
    title: Optional[str] = None
    status: str
    input_urls: list[str] = Field(default_factory=list)
    input_article_ids: list[UUID] = Field(default_factory=list)
    input_topic: Optional[str] = None
    template: Optional[str] = None
    language: str = "en"
    user_prompt: Optional[str] = None
    fetched_content: Optional[list[ContentItem]] = None
    entities: Optional[AnalysisEntities] = None
    analysis: Optional[list[ContentAnalysis]] = None
    cross_references: Optional[list[CrossReference]] = None
    insights: Optional[AnalysisInsights] = None
    current_step: Optional[str] = None
    steps_completed: int = 0
    total_steps: int = 6
    error_message: Optional[str] = None
    created_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class AnalysisJobSummary(BaseModel):
    """Lightweight summary for list view."""

    id: UUID
    title: Optional[str] = None
    status: str
    input_urls: list[str] = Field(default_factory=list)
    input_topic: Optional[str] = None
    template: Optional[str] = None
    steps_completed: int = 0
    total_steps: int = 6
    created_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class AnalysisExportResponse(BaseModel):
    """Markdown export of analysis results."""

    markdown: str
    title: str = ""
