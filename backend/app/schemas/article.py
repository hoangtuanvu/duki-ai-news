from pydantic import BaseModel, Field
from typing import Optional
from datetime import datetime


class ArticleResponse(BaseModel):
    id: str
    source_id: str
    url: str
    title: Optional[str]
    author: Optional[str]
    published_at: Optional[datetime]
    ingested_at: datetime
    extractive_summary: Optional[str] = None
    thumbnail_url: Optional[str] = None
    reading_time_minutes: Optional[int] = None
    trust_score: Optional[float]
    is_paywalled: bool
    status: str
    source_name: Optional[str] = None
    angles_available: list[str] = []
    is_bookmarked: bool = False
    topics: Optional[list[str]] = None
    relevance_score: Optional[float] = None
    recommendation_reasons: list[str] = []

    class Config:
        from_attributes = True


class UnseenResponse(BaseModel):
    articles: list[ArticleResponse]
    total_unseen: int
    has_more: bool
    next_offset: int  # offset callers should use for the next page


class MarkSeenRequest(BaseModel):
    device: Optional[str] = None
    method: str = "app"  # app, extension, read-catcher


class ArticleSearchResponse(BaseModel):
    query: str
    results: list[ArticleResponse]
    total: int
