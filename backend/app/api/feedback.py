"""Feedback API — collect user feedback from the app."""

from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, desc
from uuid import UUID
from app.database import get_db
from fastapi import Request
from app.api.deps import get_current_user, get_optional_user, check_guest_limit
from app.models.user import User
from app.models.feedback import Feedback
from app.schemas.feedback import FeedbackCreate, FeedbackResponse
import logging

logger = logging.getLogger(__name__)
router = APIRouter()


@router.post("", response_model=FeedbackResponse)
async def submit_feedback(
    body: FeedbackCreate,
    request: Request,
    current_user: Optional[User] = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    """Submit feedback — works for both authenticated and anonymous users."""
    if current_user is None:
        await check_guest_limit("feedback", request)
    fb = Feedback(
        user_id=current_user.id if current_user else None,
        category=body.category.value,
        subject=body.subject,
        body=body.body,
        rating=body.rating,
        page_url=body.page_url,
    )
    db.add(fb)
    await db.flush()
    return FeedbackResponse(
        id=str(fb.id),
        category=fb.category,
        subject=fb.subject,
        body=fb.body,
        rating=fb.rating,
        page_url=fb.page_url,
        created_at=fb.created_at.isoformat() if fb.created_at else None,
    )


@router.get("", response_model=List[FeedbackResponse])
async def list_feedback(
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List feedback submitted by the current user."""
    result = await db.execute(
        select(Feedback)
        .where(Feedback.user_id == current_user.id)
        .order_by(desc(Feedback.created_at))
        .offset(offset)
        .limit(limit)
    )
    items = result.scalars().all()
    return [
        FeedbackResponse(
            id=str(f.id),
            category=f.category,
            subject=f.subject,
            body=f.body,
            rating=f.rating,
            page_url=f.page_url,
            created_at=f.created_at.isoformat() if f.created_at else None,
        )
        for f in items
    ]
