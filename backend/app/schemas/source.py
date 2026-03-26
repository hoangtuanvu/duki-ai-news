from pydantic import BaseModel, Field
from typing import Optional
from datetime import datetime


class SourceCreate(BaseModel):
    url: str
    feed_url: Optional[str] = None
    name: Optional[str] = None
    fetch_interval_minutes: Optional[int] = None


class SourceUpdate(BaseModel):
    name: Optional[str] = None
    url: Optional[str] = None
    feed_url: Optional[str] = None
    is_active: Optional[bool] = None
    fetch_interval_minutes: Optional[int] = None


class SourceResponse(BaseModel):
    id: str
    url: str
    feed_url: Optional[str]
    name: Optional[str]
    health_score: Optional[float]
    fetch_success_rate: Optional[float]
    last_fetched_at: Optional[datetime]
    error_count: int
    fetch_interval_minutes: Optional[int] = None
    paywall_flag: bool
    is_active: bool
    political_lean: Optional[str] = None
    ownership_type: Optional[str] = None
    created_at: datetime
    is_owner: bool = False
    is_subscribed: bool = False
    is_system: bool = False

    class Config:
        from_attributes = True


class SourceHealthResponse(BaseModel):
    source_id: str
    health_score: float
    fetch_success_rate: float
    error_count: int
    paywall_flag: bool
    last_fetched_at: Optional[datetime]
    last_success_at: Optional[datetime]
