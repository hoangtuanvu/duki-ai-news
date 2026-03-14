"""Schemas for Agent Chatbot & Trends."""

from pydantic import BaseModel, Field
from typing import Optional
from datetime import datetime


# ── Chat Schemas ─────────────────────────────────────────────────────


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=5000)
    session_id: Optional[str] = None
    language: str = "en"


class ChatReference(BaseModel):
    id: str
    title: Optional[str] = None
    url: Optional[str] = None


class ChatResponse(BaseModel):
    session_id: str
    message_id: str
    content: str
    skill_used: str
    references: list[ChatReference] = []
    session_title: str


class ChatMessageResponse(BaseModel):
    id: str
    role: str
    content: str
    skill_used: Optional[str] = None
    references: list[dict] = []
    created_at: Optional[datetime] = None


class ChatSessionResponse(BaseModel):
    id: str
    title: str
    message_count: int
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None


# ── Trend Schemas ────────────────────────────────────────────────────


class TrendResponse(BaseModel):
    id: str
    topic: str
    score: float
    article_count: int
    description: Optional[str] = None
    article_ids: list[str] = []
    window_start: Optional[datetime] = None
    window_end: Optional[datetime] = None
    created_at: Optional[datetime] = None
    metadata: dict = {}


class TrendListResponse(BaseModel):
    trends: list[TrendResponse]
    total: int
