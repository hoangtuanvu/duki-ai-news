"""Admin API — source management, user management, notifications, analytics (admin-only)."""

from uuid import UUID
from typing import List
from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, desc
from app.database import get_db, AsyncSessionLocal
from app.api.deps import get_current_user
from app.models.user import User, PlanTier
from app.models.source import Source
from app.models.article import Article
from app.models.notification import Notification, NotificationType
from app.schemas.source import SourceCreate, SourceResponse
from app.services import ingestion_service
import logging

logger = logging.getLogger(__name__)

router = APIRouter()

# Default news sources to seed on first run
DEFAULT_SOURCES = [
    {
        "url": "https://techcrunch.com",
        "feed_url": "https://techcrunch.com/feed/",
        "name": "TechCrunch",
    },
    {
        "url": "https://www.theverge.com",
        "feed_url": "https://www.theverge.com/rss/index.xml",
        "name": "The Verge",
    },
    {
        "url": "https://arstechnica.com",
        "feed_url": "https://feeds.arstechnica.com/arstechnica/index",
        "name": "Ars Technica",
    },
    {
        "url": "https://www.wired.com",
        "feed_url": "https://www.wired.com/feed/rss",
        "name": "Wired",
    },
    {
        "url": "https://news.ycombinator.com",
        "feed_url": "https://news.ycombinator.com/rss",
        "name": "Hacker News",
    },
    {
        "url": "https://www.reuters.com",
        "feed_url": "https://www.reuters.com/rssFeed/technologyNews",
        "name": "Reuters Tech",
    },
    {
        "url": "https://www.bbc.com/news/technology",
        "feed_url": "https://feeds.bbci.co.uk/news/technology/rss.xml",
        "name": "BBC Tech",
    },
]


def _require_admin(user: User):
    if not user.is_admin:
        raise HTTPException(status_code=403, detail="Admin access required")


@router.get("/sources", response_model=List[SourceResponse])
async def admin_list_sources(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List all sources (admin only)."""
    _require_admin(current_user)
    result = await db.execute(select(Source).order_by(Source.created_at.desc()))
    sources = result.scalars().all()
    return [
        SourceResponse(
            id=str(s.id),
            url=s.url,
            feed_url=s.feed_url,
            name=s.name,
            health_score=s.health_score,
            fetch_success_rate=s.fetch_success_rate,
            last_fetched_at=s.last_fetched_at,
            error_count=s.error_count,
            fetch_interval_minutes=s.fetch_interval_minutes,
            paywall_flag=s.paywall_flag,
            is_active=s.is_active,
            created_at=s.created_at,
        )
        for s in sources
    ]


@router.post("/sources", response_model=SourceResponse)
async def admin_add_source(
    body: SourceCreate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Add a new source (admin only)."""
    _require_admin(current_user)

    existing = await db.execute(select(Source).where(Source.url == body.url))
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="Source URL already exists")

    source = Source(
        url=body.url,
        feed_url=body.feed_url or body.url,
        name=body.name,
    )
    db.add(source)
    await db.flush()

    async def _bg_ingest(source_id: str):
        async with AsyncSessionLocal() as session:
            try:
                result = await session.execute(
                    select(Source).where(Source.id == UUID(source_id))
                )
                src = result.scalar_one_or_none()
                if src:
                    await ingestion_service.ingest_source(src, session)
                    await session.commit()
            except Exception as e:
                logger.error("Background ingestion failed: %s", e)
                await session.rollback()

    background_tasks.add_task(_bg_ingest, str(source.id))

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
    )


@router.delete("/sources/{source_id}")
async def admin_delete_source(
    source_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete a source (admin only)."""
    _require_admin(current_user)
    result = await db.execute(select(Source).where(Source.id == UUID(source_id)))
    source = result.scalar_one_or_none()
    if not source:
        raise HTTPException(status_code=404, detail="Source not found")
    source.is_active = False
    return {"status": "ok"}


@router.post("/sources/{source_id}/ingest")
async def admin_trigger_ingest(
    source_id: str,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Trigger ingestion for a source (admin only)."""
    _require_admin(current_user)
    result = await db.execute(select(Source).where(Source.id == UUID(source_id)))
    source = result.scalar_one_or_none()
    if not source:
        raise HTTPException(status_code=404, detail="Source not found")

    async def _bg_ingest(sid: str):
        async with AsyncSessionLocal() as session:
            try:
                result = await session.execute(
                    select(Source).where(Source.id == UUID(sid))
                )
                src = result.scalar_one_or_none()
                if src:
                    await ingestion_service.ingest_source(src, session)
                    await session.commit()
            except Exception as e:
                logger.error("Ingestion failed: %s", e)
                await session.rollback()

    background_tasks.add_task(_bg_ingest, source_id)
    return {"status": "ingestion_started"}


@router.post("/seed-sources")
async def seed_default_sources(
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Seed default news sources (admin only)."""
    _require_admin(current_user)
    added = []
    for src_data in DEFAULT_SOURCES:
        existing = await db.execute(select(Source).where(Source.url == src_data["url"]))
        if existing.scalar_one_or_none():
            continue
        source = Source(
            url=src_data["url"],
            feed_url=src_data["feed_url"],
            name=src_data["name"],
        )
        db.add(source)
        await db.flush()
        added.append(str(source.id))

    async def _bg_ingest_all(source_ids: list[str]):
        for sid in source_ids:
            async with AsyncSessionLocal() as session:
                try:
                    result = await session.execute(
                        select(Source).where(Source.id == UUID(sid))
                    )
                    src = result.scalar_one_or_none()
                    if src:
                        await ingestion_service.ingest_source(src, session)
                        await session.commit()
                except Exception as e:
                    logger.error("Seed ingestion failed for %s: %s", sid, e)
                    await session.rollback()

    if added:
        background_tasks.add_task(_bg_ingest_all, added)

    return {"status": "ok", "sources_added": len(added)}


@router.get("/stats")
async def admin_stats(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get platform stats (admin only)."""
    _require_admin(current_user)
    user_count = (await db.execute(select(func.count(User.id)))).scalar() or 0
    source_count = (await db.execute(select(func.count(Source.id)))).scalar() or 0
    article_count = (await db.execute(select(func.count(Article.id)))).scalar() or 0
    active_sources = (
        await db.execute(select(func.count(Source.id)).where(Source.is_active == True))
    ).scalar() or 0
    return {
        "users": user_count,
        "sources": source_count,
        "active_sources": active_sources,
        "articles": article_count,
    }


# ── User Management ──


@router.get("/users")
async def admin_list_users(
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    search: str = Query(None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List all users with pagination and search (admin only)."""
    _require_admin(current_user)
    query = select(User)
    if search:
        query = query.where(
            User.email.ilike(f"%{search}%") | User.name.ilike(f"%{search}%")
        )
    total = (
        await db.execute(select(func.count()).select_from(query.subquery()))
    ).scalar() or 0

    query = query.order_by(desc(User.created_at)).offset(offset).limit(limit)
    result = await db.execute(query)
    users = result.scalars().all()

    return {
        "users": [
            {
                "id": str(u.id),
                "email": u.email,
                "name": u.name,
                "plan": u.plan or "free",
                "is_admin": u.is_admin or False,
                "auth_provider": u.auth_provider or "local",
                "email_verified": u.email_verified or False,
                "ai_usage_count": u.ai_usage_count or 0,
                "qa_usage_count": u.qa_usage_count or 0,
                "credits_balance": u.credits_balance or 0,
                "onboarding_completed": u.onboarding_completed or False,
                "created_at": u.created_at.isoformat() if u.created_at else None,
            }
            for u in users
        ],
        "total": total,
        "has_more": (offset + limit) < total,
    }


@router.put("/users/{user_id}")
async def admin_update_user(
    user_id: str,
    body: dict,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Update a user's plan or admin status (admin only)."""
    _require_admin(current_user)
    result = await db.execute(select(User).where(User.id == UUID(user_id)))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if "plan" in body:
        if body["plan"] in [p.value for p in PlanTier]:
            user.plan = body["plan"]
    if "is_admin" in body:
        user.is_admin = bool(body["is_admin"])

    await db.flush()
    return {
        "status": "ok",
        "user_id": str(user.id),
        "plan": user.plan,
        "is_admin": user.is_admin,
    }


# ── Notifications (send to users) ──


@router.post("/notifications/send")
async def admin_send_notification(
    body: dict,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Send a notification to specific users or all users (admin only)."""
    _require_admin(current_user)

    title = body.get("title", "").strip()
    notification_body = body.get("body", "").strip()
    notif_type = body.get("type", NotificationType.SYSTEM.value)
    user_ids = body.get("user_ids")  # None = send to all

    if not title:
        raise HTTPException(status_code=400, detail="Title is required")

    if user_ids:
        target_users = user_ids
    else:
        result = await db.execute(select(User.id))
        target_users = [str(row[0]) for row in result.all()]

    count = 0
    for uid in target_users:
        notif = Notification(
            user_id=UUID(uid),
            type=notif_type,
            title=title,
            body=notification_body,
        )
        db.add(notif)
        count += 1

    await db.flush()
    return {"status": "ok", "notifications_sent": count}


@router.post("/notifications/ai-digest")
async def admin_send_ai_digest(
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Generate and send AI news digest to all users (admin only).

    Uses the personalized daily digest service so each user only receives
    notifications about articles matching their interests."""
    _require_admin(current_user)

    from app.services.notification_service import create_daily_digest

    # Get all user IDs
    user_result = await db.execute(select(User.id))
    user_ids = [row[0] for row in user_result.all()]

    if not user_ids:
        return {"status": "no_users", "message": "No users found"}

    users_notified = 0
    for uid in user_ids:
        try:
            if await create_daily_digest(uid, db):
                users_notified += 1
        except Exception:
            pass

    await db.flush()
    return {
        "status": "ok" if users_notified > 0 else "no_articles",
        "users_notified": users_notified,
        "message": f"Personalized digests sent to {users_notified} of {len(user_ids)} users",
    }


@router.get("/pricing")
async def get_pricing():
    """Get pricing plans — credits-based model."""
    from app.config import settings

    return {
        "model": "credits",
        "free_monthly_credits": settings.FREE_MONTHLY_CREDITS,
        "credit_costs": {
            "summary": settings.CREDIT_COST_SUMMARY,
            "qa": settings.CREDIT_COST_QA,
            "newsforge": settings.CREDIT_COST_NEWSFORGE,
            "smart_digest": settings.CREDIT_COST_SMART_DIGEST,
        },
        "packages": [
            {
                "id": "free",
                "name": "Free",
                "price": 0,
                "credits": settings.FREE_MONTHLY_CREDITS,
                "period": "month",
                "description": "Monthly free credits",
                "features": [
                    "Unseen-first news feed",
                    "Source health scores",
                    "Bookmarks",
                    f"{settings.FREE_MONTHLY_CREDITS} free credits/month",
                    "Basic personalization",
                ],
            },
            {
                "id": "small",
                "name": "Starter Pack",
                "price": 2.99,
                "credits": settings.CREDIT_PACKAGE_SMALL,
                "period": "one-time",
                "description": f"{settings.CREDIT_PACKAGE_SMALL} credits",
                "features": [
                    f"{settings.CREDIT_PACKAGE_SMALL} credits",
                    "AI summaries & Q&A",
                    "Multi-angle summaries",
                    "Never expires",
                ],
            },
            {
                "id": "medium",
                "name": "Power Pack",
                "price": 9.99,
                "credits": settings.CREDIT_PACKAGE_MEDIUM,
                "period": "one-time",
                "popular": True,
                "description": f"{settings.CREDIT_PACKAGE_MEDIUM} credits",
                "features": [
                    f"{settings.CREDIT_PACKAGE_MEDIUM} credits",
                    "AI summaries & Q&A",
                    "Multi-angle summaries",
                    "NewsForge access",
                    "Smart Digest",
                    "Never expires",
                ],
            },
            {
                "id": "large",
                "name": "Pro Pack",
                "price": 29.99,
                "credits": settings.CREDIT_PACKAGE_LARGE,
                "period": "one-time",
                "description": f"{settings.CREDIT_PACKAGE_LARGE} credits",
                "features": [
                    f"{settings.CREDIT_PACKAGE_LARGE} credits",
                    "AI summaries & Q&A",
                    "Multi-angle summaries",
                    "NewsForge access",
                    "Smart Digest",
                    "Priority support",
                    "Never expires",
                ],
            },
        ],
    }


# ── Email Marketing ──


@router.post("/email/broadcast")
async def admin_email_broadcast(
    body: dict,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Send a marketing email broadcast to all users or specific users (admin only).

    Body fields:
      - template: "announcement" | "digest" | "custom"
      - subject: str (required for custom)
      - title: str
      - body: str (HTML content for custom, plain text for others)
      - cta_text: str (optional button text)
      - cta_url: str (optional button URL)
      - user_ids: list[str] | null (null = all users)
    """
    _require_admin(current_user)

    template = body.get("template", "custom")
    title = body.get("title", "").strip()
    email_body = body.get("body", "").strip()
    subject = body.get("subject", title).strip()
    cta_text = body.get("cta_text")
    cta_url = body.get("cta_url")
    user_ids = body.get("user_ids")

    if not title and not subject:
        raise HTTPException(status_code=400, detail="Title or subject is required")

    from app.config import settings

    if not settings.SMTP_HOST:
        raise HTTPException(status_code=503, detail="SMTP not configured")

    # Gather recipients
    if user_ids:
        result = await db.execute(
            select(User.email, User.name).where(
                User.id.in_([UUID(uid) for uid in user_ids])
            )
        )
    else:
        result = await db.execute(select(User.email, User.name))
    recipients = result.all()

    if not recipients:
        return {"status": "no_recipients", "sent": 0}

    from app.services import email_service

    async def _send_batch(recips: list):
        sent = 0
        for email, name in recips:
            try:
                if template == "announcement":
                    await email_service.send_feature_announcement_email(
                        email, title, email_body, cta_text, cta_url
                    )
                else:
                    await email_service.send_admin_broadcast_email(
                        email, subject, email_body
                    )
                sent += 1
            except Exception as e:
                logger.error("Broadcast email failed for %s: %s", email, e)
        return sent

    background_tasks.add_task(_send_batch, list(recipients))

    return {
        "status": "queued",
        "recipients": len(recipients),
        "template": template,
    }
