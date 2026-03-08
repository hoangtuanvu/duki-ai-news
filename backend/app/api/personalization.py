from uuid import UUID
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from app.database import get_db
from app.api.deps import get_current_user
from app.models.user import User
from app.models.article import Article
from app.models.seen import UserArticleSeen
from app.services import personalization_service
from app.schemas.personalization import (
    UserPreferenceResponse,
    UserPreferenceUpdate,
    DwellTimeReport,
)

router = APIRouter()


@router.get("/preferences", response_model=UserPreferenceResponse)
async def get_preferences(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get current user's personalization preferences."""
    pref = await personalization_service.get_or_create_preferences(current_user.id, db)
    return UserPreferenceResponse(
        preferred_topics=pref.preferred_topics or [],
        blocked_topics=pref.blocked_topics or [],
        preferred_source_ids=[str(sid) for sid in (pref.preferred_source_ids or [])],
        blocked_source_ids=[str(sid) for sid in (pref.blocked_source_ids or [])],
        personalization_enabled=pref.personalization_enabled,
        min_trust_score=pref.min_trust_score or 0.0,
        prefer_streaming=pref.prefer_streaming or False,
    )


@router.put("/preferences", response_model=UserPreferenceResponse)
async def update_preferences(
    body: UserPreferenceUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Update user's personalization preferences."""
    pref = await personalization_service.get_or_create_preferences(current_user.id, db)

    if body.preferred_topics is not None:
        pref.preferred_topics = body.preferred_topics
    if body.blocked_topics is not None:
        pref.blocked_topics = body.blocked_topics
    if body.preferred_source_ids is not None:
        pref.preferred_source_ids = [UUID(sid) for sid in body.preferred_source_ids]
    if body.blocked_source_ids is not None:
        pref.blocked_source_ids = [UUID(sid) for sid in body.blocked_source_ids]
    if body.personalization_enabled is not None:
        pref.personalization_enabled = body.personalization_enabled
    if body.min_trust_score is not None:
        pref.min_trust_score = body.min_trust_score
    if body.prefer_streaming is not None:
        pref.prefer_streaming = body.prefer_streaming

    await db.flush()

    return UserPreferenceResponse(
        preferred_topics=pref.preferred_topics or [],
        blocked_topics=pref.blocked_topics or [],
        preferred_source_ids=[str(sid) for sid in (pref.preferred_source_ids or [])],
        blocked_source_ids=[str(sid) for sid in (pref.blocked_source_ids or [])],
        personalization_enabled=pref.personalization_enabled,
        min_trust_score=pref.min_trust_score or 0.0,
        prefer_streaming=pref.prefer_streaming or False,
    )


@router.post("/dwell")
async def report_dwell_time(
    body: DwellTimeReport,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Report dwell time for an article and update interest profile."""
    article_id = UUID(body.article_id)

    # Update dwell_seconds on the seen record
    result = await db.execute(
        select(UserArticleSeen)
        .where(
            UserArticleSeen.user_id == current_user.id,
            UserArticleSeen.article_id == article_id,
        )
        .limit(1)
    )
    seen = result.scalar_one_or_none()
    if seen:
        seen.dwell_seconds = body.dwell_seconds

    # If user spent meaningful time (>10s), update interest profile
    if body.dwell_seconds >= 10:
        article_result = await db.execute(
            select(Article).where(Article.id == article_id)
        )
        article = article_result.scalar_one_or_none()
        if article:
            await personalization_service.update_interest_embedding(
                current_user.id, article, db
            )

    return {"status": "ok"}


@router.get("/usage")
async def get_ai_usage(
    current_user: User = Depends(get_current_user),
):
    """Get current user's AI usage info."""
    from app.services import usage_service

    return usage_service.get_usage_info(current_user)
