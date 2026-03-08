from pydantic import BaseModel
from typing import Optional
from datetime import datetime


class SummaryResponse(BaseModel):
    id: str
    article_id: str
    angle: str
    text: str
    model: Optional[str]
    confidence: Optional[float]
    source_offsets: Optional[list[int]]
    created_at: datetime

    class Config:
        from_attributes = True


class AnchorResponse(BaseModel):
    id: str
    summary_id: str
    sentence_index: int
    source_offsets: Optional[list[int]]
    snippet: Optional[str]
    confidence: Optional[float]

    class Config:
        from_attributes = True
