from pydantic import BaseModel
from typing import Optional
from datetime import datetime


class GenerateRequest(BaseModel):
    prompt: str
    source_article_ids: list[str] = []

    @property
    def valid_article_ids(self) -> list[str]:
        """Return only non-empty, valid UUID strings."""
        from uuid import UUID
        result = []
        for aid in self.source_article_ids:
            try:
                UUID(aid)
                result.append(aid)
            except (ValueError, AttributeError):
                pass
        return result


class GenerationJobResponse(BaseModel):
    id: str
    user_id: str
    prompt: Optional[str]
    draft: Optional[str]
    status: str
    model: Optional[str]
    temperature: Optional[float]
    source_article_ids: Optional[list[str]]
    ai_watermark: Optional[str]
    created_at: datetime
    published_at: Optional[datetime]

    class Config:
        from_attributes = True


class ReviewRequest(BaseModel):
    action: str  # approve, reject, modify
    diff: Optional[str] = None
