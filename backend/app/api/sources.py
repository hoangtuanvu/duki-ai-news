from uuid import UUID
from typing import List
from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, or_, func
from app.database import get_db, AsyncSessionLocal
from app.api.deps import get_current_user
from app.models.user import User
from app.models.source import Source
from app.models.subscription import UserSourceSubscription
from app.models.user_preference import UserPreference
from app.schemas.source import (
    SourceCreate,
    SourceUpdate,
    SourceResponse,
    SourceHealthResponse,
)
from app.services import trust_service, ingestion_service
import logging

logger = logging.getLogger(__name__)

router = APIRouter()


async def _get_blocked_source_ids(user_id: UUID, db: AsyncSession) -> set[UUID]:
    result = await db.execute(
        select(UserPreference.blocked_source_ids).where(
            UserPreference.user_id == user_id
        )
    )
    blocked = result.scalar_one_or_none()
    return set(blocked or [])


def _to_source_response(
    source: Source,
    current_user: User,
    blocked_source_ids: set[UUID] | None = None,
    subscribed_ids: set[UUID] | None = None,
) -> SourceResponse:
    blocked_ids = blocked_source_ids or set()
    subs = subscribed_ids or set()
    effective_active = bool(source.is_active and source.id not in blocked_ids)
    return SourceResponse(
        id=str(source.id),
        url=source.url,
        feed_url=source.feed_url,
        name=source.name,
        health_score=source.health_score,
        fetch_success_rate=source.fetch_success_rate,
        last_fetched_at=source.last_fetched_at,
        error_count=source.error_count,
        fetch_interval_minutes=source.fetch_interval_minutes,
        paywall_flag=source.paywall_flag,
        is_active=effective_active,
        created_at=source.created_at,
        is_owner=source.user_id == current_user.id,
        is_subscribed=source.id in subs,
        is_system=source.user_id is None,
    )


@router.get("", response_model=List[SourceResponse])
async def list_sources(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List sources visible to the current user (global + own + subscribed)."""
    # Get subscribed source IDs
    sub_result = await db.execute(
        select(UserSourceSubscription.source_id).where(
            UserSourceSubscription.user_id == current_user.id
        )
    )
    subscribed_ids = set(row[0] for row in sub_result.all())

    conditions = [
        Source.user_id.is_(None),
        Source.user_id == current_user.id,
    ]
    if subscribed_ids:
        conditions.append(Source.id.in_(subscribed_ids))

    result = await db.execute(
        select(Source).where(or_(*conditions)).order_by(Source.created_at.desc())
    )
    sources = result.scalars().all()
    blocked_source_ids = await _get_blocked_source_ids(current_user.id, db)
    return [
        _to_source_response(
            s,
            current_user=current_user,
            blocked_source_ids=blocked_source_ids,
            subscribed_ids=subscribed_ids,
        )
        for s in sources
    ]


@router.get("/limit-status")
async def get_source_limit_status(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return the current user's source count and limit."""
    is_free = current_user.plan in ("free", None)
    limit = 10 if is_free else None
    owned = (
        await db.execute(
            select(func.count(Source.id)).where(Source.user_id == current_user.id)
        )
    ).scalar() or 0
    subs = (
        await db.execute(
            select(func.count(UserSourceSubscription.source_id)).where(
                UserSourceSubscription.user_id == current_user.id
            )
        )
    ).scalar() or 0
    count = owned + subs
    return {
        "count": count,
        "limit": limit,
        "is_free": is_free,
        "at_limit": is_free and count >= 10,
    }


@router.post("", response_model=SourceResponse)
async def create_source(
    body: SourceCreate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Onboard a new feed source or subscribe to an existing one."""
    # Enforce source limit for free-tier users
    if current_user.plan in ("free", None):
        owned = (
            await db.execute(
                select(func.count(Source.id)).where(Source.user_id == current_user.id)
            )
        ).scalar() or 0
        subs = (
            await db.execute(
                select(func.count(UserSourceSubscription.source_id)).where(
                    UserSourceSubscription.user_id == current_user.id
                )
            )
        ).scalar() or 0
        if owned + subs >= 10:
            raise HTTPException(status_code=402, detail="SOURCE_LIMIT_REACHED")

    # Check for existing source with same URL
    existing_result = await db.execute(select(Source).where(Source.url == body.url))
    existing_source = existing_result.scalar_one_or_none()

    if existing_source:
        # Source URL exists — subscribe the user instead of creating duplicate
        sub_check = await db.execute(
            select(UserSourceSubscription).where(
                UserSourceSubscription.user_id == current_user.id,
                UserSourceSubscription.source_id == existing_source.id,
            )
        )
        if sub_check.scalar_one_or_none():
            raise HTTPException(
                status_code=400,
                detail="You are already subscribed to this source",
            )

        # Also skip if user already owns this source
        if existing_source.user_id == current_user.id:
            raise HTTPException(
                status_code=400,
                detail="You already own this source",
            )

        # Create subscription
        sub = UserSourceSubscription(
            user_id=current_user.id, source_id=existing_source.id
        )
        db.add(sub)
        await db.flush()

        return SourceResponse(
            id=str(existing_source.id),
            url=existing_source.url,
            feed_url=existing_source.feed_url,
            name=existing_source.name,
            health_score=existing_source.health_score,
            fetch_success_rate=existing_source.fetch_success_rate,
            last_fetched_at=existing_source.last_fetched_at,
            error_count=existing_source.error_count,
            fetch_interval_minutes=existing_source.fetch_interval_minutes,
            paywall_flag=existing_source.paywall_flag,
            is_active=existing_source.is_active,
            created_at=existing_source.created_at,
            is_owner=False,
            is_subscribed=True,
            is_system=existing_source.user_id is None,
        )

    # New source — create and start ingestion
    source = Source(
        user_id=current_user.id,
        url=body.url,
        feed_url=body.feed_url or body.url,
        name=body.name,
        fetch_interval_minutes=body.fetch_interval_minutes,
    )
    db.add(source)
    await db.flush()
    source_id = source.id

    async def _run_ingestion(sid: UUID):
        async with AsyncSessionLocal() as session:
            try:
                result = await session.execute(select(Source).where(Source.id == sid))
                src = result.scalar_one_or_none()
                if src:
                    articles = await ingestion_service.ingest_source(src, session)
                    await session.commit()
                    logger.info(
                        "Background ingestion: %d articles from source %s",
                        len(articles),
                        sid,
                    )
            except Exception as exc:
                await session.rollback()
                logger.error("Background ingestion failed for source %s: %s", sid, exc)

    background_tasks.add_task(_run_ingestion, source_id)

    return SourceResponse(
        id=str(source.id),
        url=source.url,
        feed_url=source.feed_url,
        name=source.name,
        health_score=source.health_score,
        fetch_success_rate=source.fetch_success_rate,
        last_fetched_at=source.last_fetched_at,
        error_count=source.error_count,
        fetch_interval_minutes=source.fetch_interval_minutes,
        paywall_flag=source.paywall_flag,
        is_active=source.is_active,
        created_at=source.created_at,
        is_owner=True,
        is_subscribed=False,
        is_system=False,
    )


@router.get("/{source_id}", response_model=SourceResponse)
async def get_source(
    source_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Source).where(
            Source.id == UUID(source_id),
            or_(Source.user_id.is_(None), Source.user_id == current_user.id),
        )
    )
    source = result.scalar_one_or_none()
    if not source:
        raise HTTPException(status_code=404, detail="Source not found")

    blocked_source_ids = await _get_blocked_source_ids(current_user.id, db)
    return _to_source_response(
        source,
        current_user=current_user,
        blocked_source_ids=blocked_source_ids,
    )


@router.put("/{source_id}", response_model=SourceResponse)
async def update_source(
    source_id: str,
    body: SourceUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(Source).where(Source.id == UUID(source_id)))
    source = result.scalar_one_or_none()
    if not source:
        raise HTTPException(status_code=404, detail="Source not found")

    is_owner = source.user_id == current_user.id
    is_subscribed = False
    if not is_owner and source.user_id is not None:
        sub_result = await db.execute(
            select(UserSourceSubscription).where(
                UserSourceSubscription.user_id == current_user.id,
                UserSourceSubscription.source_id == source.id,
            )
        )
        is_subscribed = sub_result.scalar_one_or_none() is not None
        if not is_subscribed:
            raise HTTPException(status_code=404, detail="Source not found")

    if not is_owner:
        if any(
            value is not None
            for value in [
                body.name,
                body.url,
                body.feed_url,
                body.fetch_interval_minutes,
            ]
        ):
            raise HTTPException(
                status_code=403,
                detail="Only source owners can edit source metadata",
            )

        pref_result = await db.execute(
            select(UserPreference).where(UserPreference.user_id == current_user.id)
        )
        pref = pref_result.scalar_one_or_none()
        if not pref:
            pref = UserPreference(user_id=current_user.id)
            db.add(pref)
            await db.flush()

        blocked_sources = list(pref.blocked_source_ids or [])
        if body.is_active is not None:
            if body.is_active:
                blocked_sources = [sid for sid in blocked_sources if sid != source.id]
            elif source.id not in blocked_sources:
                blocked_sources.append(source.id)
            pref.blocked_source_ids = blocked_sources

        await db.flush()

        effective_blocked = set(pref.blocked_source_ids or [])
        return _to_source_response(
            source,
            current_user=current_user,
            blocked_source_ids=effective_blocked,
            subscribed_ids={source.id} if is_subscribed else set(),
        )

    if body.name is not None:
        source.name = body.name
    if body.url is not None:
        source.url = body.url
    if body.feed_url is not None:
        source.feed_url = body.feed_url
    if body.is_active is not None:
        source.is_active = body.is_active
    if body.fetch_interval_minutes is not None:
        source.fetch_interval_minutes = body.fetch_interval_minutes

    await db.flush()

    return _to_source_response(
        source,
        current_user=current_user,
        blocked_source_ids=set(),
        subscribed_ids=set(),
    )


@router.get("/{source_id}/health", response_model=SourceHealthResponse)
async def get_source_health(
    source_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Source).where(
            Source.id == UUID(source_id),
            or_(Source.user_id.is_(None), Source.user_id == current_user.id),
        )
    )
    source = result.scalar_one_or_none()
    if not source:
        raise HTTPException(status_code=404, detail="Source not found")

    # Recompute health score
    score = await trust_service.compute_health(source.id, db)

    return SourceHealthResponse(
        source_id=str(source.id),
        health_score=score,
        fetch_success_rate=source.fetch_success_rate or 0.0,
        error_count=source.error_count or 0,
        paywall_flag=source.paywall_flag,
        last_fetched_at=source.last_fetched_at,
        last_success_at=source.last_success_at,
    )


@router.post("/{source_id}/ingest")
async def trigger_ingestion(
    source_id: str,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Manually trigger ingestion for a source."""
    result = await db.execute(
        select(Source).where(
            Source.id == UUID(source_id),
            or_(Source.user_id.is_(None), Source.user_id == current_user.id),
        )
    )
    source = result.scalar_one_or_none()
    if not source:
        raise HTTPException(status_code=404, detail="Source not found")

    sid = source.id

    async def _run_ingestion(sid: UUID):
        async with AsyncSessionLocal() as session:
            try:
                result = await session.execute(select(Source).where(Source.id == sid))
                src = result.scalar_one_or_none()
                if src:
                    articles = await ingestion_service.ingest_source(src, session)
                    await session.commit()
                    logger.info(
                        "Manual ingestion: %d articles from source %s",
                        len(articles),
                        sid,
                    )
            except Exception as exc:
                await session.rollback()
                logger.error("Manual ingestion failed for source %s: %s", sid, exc)

    background_tasks.add_task(_run_ingestion, sid)
    return {"status": "ingestion_triggered", "source_id": str(sid)}


@router.delete("/{source_id}")
async def delete_source(
    source_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete an owned source; if shared, transfer ownership to another subscriber."""
    from sqlalchemy import delete as sql_delete
    from app.models.article import Article
    from app.models.anchor import Anchor
    from app.models.summary import Summary
    from app.models.seen import UserArticleSeen
    from app.models.bookmark import Bookmark

    result = await db.execute(
        select(Source).where(
            Source.id == UUID(source_id),
            Source.user_id == current_user.id,
        )
    )
    source = result.scalar_one_or_none()
    if not source:
        raise HTTPException(status_code=404, detail="Source not found")

    # If other users are subscribed, keep the source and promote a subscriber.
    promoted_sub_result = await db.execute(
        select(UserSourceSubscription)
        .where(UserSourceSubscription.source_id == source.id)
        .order_by(UserSourceSubscription.created_at.asc())
        .limit(1)
    )
    promoted_sub = promoted_sub_result.scalar_one_or_none()
    if promoted_sub:
        source.user_id = promoted_sub.user_id
        await db.delete(promoted_sub)
        return {"status": "deleted"}

    # Collect article IDs for this source
    article_ids_result = await db.execute(
        select(Article.id).where(Article.source_id == source.id)
    )
    article_ids = [row[0] for row in article_ids_result.all()]

    if article_ids:
        # Delete anchors (reference summaries → articles)
        summary_ids_result = await db.execute(
            select(Summary.id).where(Summary.article_id.in_(article_ids))
        )
        summary_ids = [row[0] for row in summary_ids_result.all()]
        if summary_ids:
            await db.execute(
                sql_delete(Anchor).where(Anchor.summary_id.in_(summary_ids))
            )

        # Delete summaries, seen records, bookmarks
        await db.execute(sql_delete(Summary).where(Summary.article_id.in_(article_ids)))
        await db.execute(
            sql_delete(UserArticleSeen).where(
                UserArticleSeen.article_id.in_(article_ids)
            )
        )
        await db.execute(
            sql_delete(Bookmark).where(Bookmark.article_id.in_(article_ids))
        )

        # Delete articles
        await db.execute(sql_delete(Article).where(Article.source_id == source.id))

    await db.delete(source)
    return {"status": "deleted"}


@router.delete("/{source_id}/unsubscribe")
async def unsubscribe_source(
    source_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Remove a subscription to a shared/global source."""
    result = await db.execute(
        select(UserSourceSubscription).where(
            UserSourceSubscription.user_id == current_user.id,
            UserSourceSubscription.source_id == UUID(source_id),
        )
    )
    sub = result.scalar_one_or_none()
    if sub:
        await db.delete(sub)
    # Even if no explicit subscription row (globally visible source), we just return ok
    return {"status": "unsubscribed"}
