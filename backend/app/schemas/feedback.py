from pydantic import BaseModel, Field
from typing import Optional
from enum import Enum


class FeedbackCategory(str, Enum):
    bug = "bug"
    feature = "feature"
    content = "content"
    ui = "ui"
    general = "general"


class FeedbackCreate(BaseModel):
    category: FeedbackCategory = FeedbackCategory.general
    subject: str = Field(..., min_length=1, max_length=255)
    body: str = Field(..., min_length=1, max_length=5000)
    rating: Optional[int] = Field(None, ge=1, le=5)
    page_url: Optional[str] = Field(None, max_length=2000)


class FeedbackResponse(BaseModel):
    id: str
    category: str
    subject: str
    body: str
    rating: Optional[int]
    page_url: Optional[str]
    created_at: Optional[str]
