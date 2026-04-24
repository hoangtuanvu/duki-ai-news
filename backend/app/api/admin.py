"""Admin API — source management, user management, notifications, analytics (admin-only)."""

from uuid import UUID
from typing import List
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, desc, exists as sa_exists
from app.database import get_db, AsyncSessionLocal
from app.api.deps import get_current_user
from app.models.user import User, PlanTier
from app.models.source import Source
from app.models.article import Article, ArticleStatus
from app.models.notification import Notification, NotificationType
from app.models.seen import UserArticleSeen
from app.models.user_preference import UserPreference
from app.models.credit_adjustment import CreditAdjustment
from app.config import settings
from app.schemas.source import SourceCreate, SourceResponse
from app.services import ingestion_service, email_service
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


def _pick_locale_text(locale: str, english: str, vietnamese: str) -> str:
    return vietnamese if (locale or "en").lower().startswith("vi") else english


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
    """Get platform stats (admin only) — includes product strategy metrics."""
    _require_admin(current_user)
    now = datetime.now(timezone.utc)
    seven_days_ago = now - timedelta(days=7)
    thirty_days_ago = now - timedelta(days=30)

    # ── Basic counts ──────────────────────────────────────────────────────────
    user_count = (await db.execute(select(func.count(User.id)))).scalar() or 0
    source_count = (await db.execute(select(func.count(Source.id)))).scalar() or 0
    article_count = (await db.execute(select(func.count(Article.id)))).scalar() or 0
    active_sources = (
        await db.execute(select(func.count(Source.id)).where(Source.is_active == True))
    ).scalar() or 0

    # ── Growth metrics ────────────────────────────────────────────────────────
    new_users_7d = (
        await db.execute(
            select(func.count(User.id)).where(User.created_at >= seven_days_ago)
        )
    ).scalar() or 0

    new_users_30d = (
        await db.execute(
            select(func.count(User.id)).where(User.created_at >= thirty_days_ago)
        )
    ).scalar() or 0

    # ── North Star: Weekly Active Readers (WAR) ───────────────────────────────
    # Unique users who read ≥1 article in the last 7 days
    war = (
        await db.execute(
            select(func.count(func.distinct(UserArticleSeen.user_id))).where(
                UserArticleSeen.seen_at >= seven_days_ago
            )
        )
    ).scalar() or 0

    # ── Pro/paid user metrics ─────────────────────────────────────────────────
    pro_users = (
        await db.execute(
            select(func.count(User.id)).where(User.plan.in_(["pro", "enterprise"]))
        )
    ).scalar() or 0

    free_users = (
        await db.execute(select(func.count(User.id)).where(User.plan == "free"))
    ).scalar() or 0

    # Free → Pro conversion rate
    conversion_rate = (
        round((pro_users / user_count * 100), 1) if user_count > 0 else 0.0
    )

    # ── 7-day retention for new Pro subscribers ───────────────────────────────
    # Pro users created in last 30-37 days who also read in last 7 days
    cohort_start = now - timedelta(days=37)
    cohort_end = now - timedelta(days=30)
    cohort_pro = (
        await db.execute(
            select(func.count(User.id)).where(
                User.plan.in_(["pro", "enterprise"]),
                User.created_at >= cohort_start,
                User.created_at <= cohort_end,
            )
        )
    ).scalar() or 0

    cohort_retained_q = (
        select(func.count(func.distinct(UserArticleSeen.user_id)))
        .join(User, User.id == UserArticleSeen.user_id)
        .where(
            User.plan.in_(["pro", "enterprise"]),
            User.created_at >= cohort_start,
            User.created_at <= cohort_end,
            UserArticleSeen.seen_at >= seven_days_ago,
        )
    )
    cohort_retained = (await db.execute(cohort_retained_q)).scalar() or 0
    retention_7d = (
        round((cohort_retained / cohort_pro * 100), 1) if cohort_pro > 0 else None
    )

    # ── Vietnamese language usage ─────────────────────────────────────────────
    vi_users = (
        await db.execute(select(func.count(User.id)).where(User.locale == "vi"))
    ).scalar() or 0
    vi_pct = round((vi_users / user_count * 100), 1) if user_count > 0 else 0.0

    # ── MRR estimation (active subscriptions × base price) ───────────────────
    active_subscriptions = (
        await db.execute(
            select(func.count(User.id)).where(
                User.lemon_subscription_status == "active"
            )
        )
    ).scalar() or 0
    # Pro = $9/mo; Enterprise = $19/mo — estimate with Pro price for simplicity
    estimated_mrr = active_subscriptions * 9

    # ── Article engagement ────────────────────────────────────────────────────
    reads_7d = (
        await db.execute(
            select(func.count(UserArticleSeen.id)).where(
                UserArticleSeen.seen_at >= seven_days_ago
            )
        )
    ).scalar() or 0

    return {
        # Basic
        "users": user_count,
        "sources": source_count,
        "active_sources": active_sources,
        "articles": article_count,
        # Growth
        "new_users_7d": new_users_7d,
        "new_users_30d": new_users_30d,
        # North Star
        "war": war,
        # Conversion
        "pro_users": pro_users,
        "free_users": free_users,
        "conversion_rate": conversion_rate,
        # Retention
        "retention_7d": retention_7d,
        "cohort_pro_size": cohort_pro,
        # Language
        "vi_users": vi_users,
        "vi_pct": vi_pct,
        # Revenue
        "active_subscriptions": active_subscriptions,
        "estimated_mrr": estimated_mrr,
        # Engagement
        "reads_7d": reads_7d,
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


@router.post("/users/{user_id}/credits")
async def admin_adjust_user_credits(
    user_id: str,
    body: dict,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Adjust a user's credits with audit trail (admin only)."""
    _require_admin(current_user)

    result = await db.execute(select(User).where(User.id == UUID(user_id)))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    operation = str(body.get("operation") or "").strip().lower()
    reason = str(body.get("reason") or "").strip()
    if not reason:
        raise HTTPException(status_code=400, detail="Reason is required")

    if operation not in {"add", "adjust", "set"}:
        raise HTTPException(
            status_code=400,
            detail="operation must be one of: add, adjust, set",
        )

    before = int(user.credits_balance or 0)

    if operation in {"add", "adjust"}:
        raw_amount = body.get("amount")
        if raw_amount is None:
            raise HTTPException(status_code=400, detail="amount is required")
        try:
            amount = int(raw_amount)
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail="amount must be an integer")

        if operation == "add" and amount <= 0:
            raise HTTPException(
                status_code=400,
                detail="amount must be greater than 0 for add operation",
            )
        if operation == "adjust" and amount == 0:
            raise HTTPException(
                status_code=400,
                detail="amount must be non-zero for adjust operation",
            )

        delta = amount
        after = before + delta
    else:
        raw_target = body.get("target_balance")
        if raw_target is None:
            raise HTTPException(status_code=400, detail="target_balance is required")
        try:
            target_balance = int(raw_target)
        except (TypeError, ValueError):
            raise HTTPException(
                status_code=400,
                detail="target_balance must be an integer",
            )

        if target_balance < 0:
            raise HTTPException(
                status_code=400,
                detail="target_balance must be greater than or equal to 0",
            )

        after = target_balance
        delta = after - before

    if after < 0:
        raise HTTPException(
            status_code=400, detail="Credits balance cannot be negative"
        )

    user.credits_balance = after

    adjustment = CreditAdjustment(
        user_id=user.id,
        admin_user_id=current_user.id,
        operation=operation,
        amount_delta=delta,
        balance_before=before,
        balance_after=after,
        reason=reason,
    )
    db.add(adjustment)

    locale = (user.locale or "en").lower()
    signed_delta = f"{delta:+d}"
    notif_title = _pick_locale_text(
        locale,
        "Credits updated",
        "Số credit đã được cập nhật",
    )
    notif_body = _pick_locale_text(
        locale,
        f"An admin adjusted your credits ({signed_delta}). New balance: {after}.",
        f"Quản trị viên đã điều chỉnh credit của bạn ({signed_delta}). Số dư mới: {after}.",
    )
    db.add(
        Notification(
            user_id=user.id,
            type=NotificationType.PLAN_UPDATE.value,
            title=notif_title,
            body=notif_body,
        )
    )

    await db.flush()
    return {
        "status": "ok",
        "user_id": str(user.id),
        "operation": operation,
        "balance_before": before,
        "balance_after": after,
        "delta": delta,
        "reason": reason,
    }


@router.delete("/users/{user_id}")
async def admin_delete_user(
    user_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete a user account and related data (admin only)."""
    _require_admin(current_user)

    target_id = UUID(user_id)
    if target_id == current_user.id:
        raise HTTPException(
            status_code=400,
            detail="Admin cannot delete their own account from this endpoint",
        )

    result = await db.execute(select(User).where(User.id == target_id))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    from app.services.account_service import delete_user_account

    await delete_user_account(target_id, db)
    return {"status": "ok", "deleted_user_id": str(target_id)}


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


# ── Email ──

# Available email types and their human-readable labels
_EMAIL_TYPE_LABELS: dict[str, str] = {
    "welcome": "Welcome Email",
    "announcement": "Feature Announcement",
    "digest": "News Digest",
    "usage_warning": "Usage Warning",
    "credits": "Credits Purchased",
    "streak": "Reading Streak Milestone",
    "weekly_report": "Weekly Reading Report",
    "breaking_news": "Breaking News Alert",
    "broadcast": "Custom Broadcast",
}


@router.get("/email/delivery-diagnostic/{user_id}")
async def admin_email_delivery_diagnostic(
    user_id: str,
    email_type: str = Query("digest"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Explain whether a specific user would receive a given automated email now.

    This endpoint is intended for debugging skipped deliveries in production.
    Currently supports: digest, breaking_news, streak, weekly_report.
    """
    _require_admin(current_user)

    if email_type not in {"digest", "breaking_news", "streak", "weekly_report"}:
        raise HTTPException(
            status_code=400,
            detail="email_type must be one of: digest, breaking_news, streak, weekly_report",
        )

    result = await db.execute(select(User).where(User.id == UUID(user_id)))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    pref_result = await db.execute(
        select(UserPreference).where(UserPreference.user_id == user.id)
    )
    pref = pref_result.scalar_one_or_none()

    reasons: list[str] = []
    now_utc = datetime.now(timezone.utc)

    transport = email_service.get_email_transport_diagnostic()
    transport_configured = bool(transport["transport_configured"])
    if not transport_configured:
        reasons.append("transport_missing")
    if (
        transport["gmail_token_present"]
        and not transport["gmail_oauth_ready"]
        and not transport["smtp_host_configured"]
    ):
        reasons.append("gmail_oauth_missing")

    if not (user.email or "").strip():
        reasons.append("missing_email")

    if not user.email_verified:
        reasons.append("email_unverified")

    if email_type == "digest":
        digest_enabled = (
            pref.email_digest_enabled
            if pref and pref.email_digest_enabled is not None
            else True
        )
        if not digest_enabled:
            reasons.append("digest_disabled")

        preferred_hour = (
            pref.email_digest_hour if pref and pref.email_digest_hour is not None else 7
        )
        if now_utc.hour != preferred_hour:
            reasons.append("hour_mismatch")

        # Mirrors ingestion_worker.send_daily_digest_task logic: unseen READY articles in 24h.
        # Uses NOT EXISTS subquery instead of notin_() to avoid unbounded IN-list params.
        cutoff = now_utc - timedelta(hours=24)
        unseen_subq = select(UserArticleSeen.article_id).where(
            UserArticleSeen.user_id == user.id,
            UserArticleSeen.article_id == Article.id,
        )
        unseen_query = select(func.count(Article.id)).where(
            Article.is_deleted == False,
            Article.status == ArticleStatus.READY,
            Article.ingested_at >= cutoff,
            ~sa_exists(unseen_subq),
        )
        unseen_24h = (await db.execute(unseen_query)).scalar_one() or 0
        if unseen_24h == 0:
            reasons.append("no_unseen_articles")

        return {
            "email_type": email_type,
            "user_id": str(user.id),
            "email": user.email,
            "locale": user.locale or "en",
            "can_send_now": len(reasons) == 0,
            "reasons": reasons,
            "context": {
                "current_utc_hour": now_utc.hour,
                "preferred_digest_hour": preferred_hour,
                "unseen_last_24h": unseen_24h,
                "email_verified": bool(user.email_verified),
                "transport_configured": transport_configured,
                "active_transport": transport["active_transport"],
                "gmail_token_present": transport["gmail_token_present"],
                "gmail_oauth_ready": transport["gmail_oauth_ready"],
                "smtp_host_configured": transport["smtp_host_configured"],
            },
        }

    if email_type == "breaking_news":
        breaking_enabled = (
            pref.email_breaking_news_enabled
            if pref and pref.email_breaking_news_enabled is not None
            else False
        )
        if not breaking_enabled:
            reasons.append("breaking_news_disabled")

    if email_type == "streak":
        streak_enabled = (
            pref.email_streak_alerts_enabled
            if pref and pref.email_streak_alerts_enabled is not None
            else True
        )
        if not streak_enabled:
            reasons.append("streak_alerts_disabled")

    if email_type == "weekly_report":
        weekly_enabled = pref.email_weekly_report_enabled if pref else False
        if not weekly_enabled:
            reasons.append("weekly_report_disabled")

    return {
        "email_type": email_type,
        "user_id": str(user.id),
        "email": user.email,
        "locale": user.locale or "en",
        "can_send_now": len(reasons) == 0,
        "reasons": reasons,
        "context": {
            "email_verified": bool(user.email_verified),
            "transport_configured": transport_configured,
            "active_transport": transport["active_transport"],
            "gmail_token_present": transport["gmail_token_present"],
            "gmail_oauth_ready": transport["gmail_oauth_ready"],
            "smtp_host_configured": transport["smtp_host_configured"],
        },
    }


@router.get("/email/types")
async def admin_get_email_types(
    current_user: User = Depends(get_current_user),
):
    """Return available email types for the admin email sender (admin only)."""
    _require_admin(current_user)
    return {"types": [{"id": k, "label": v} for k, v in _EMAIL_TYPE_LABELS.items()]}


@router.post("/email/send")
async def admin_send_email(
    body: dict,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Send any email type to a test address or broadcast to users (admin only).

    Body fields:
      - email_type: str  — one of the keys returned by GET /email/types
      - to_email: str | null  — if set, send only to this address (test mode)
      - to_name: str | null   — recipient name override for test mode
      - broadcast_all: bool   — send to ALL users (ignored when to_email is set)
      - user_ids: list[str] | null — send to specific users (ignored when to_email set)
      - params: dict          — type-specific parameters (see below)

    params by email_type:
      welcome:        {}
      announcement:   {feature_title, feature_description, cta_text?, cta_url?}
      digest:         {articles?: [{title, source_name, id, trust_score}]}
      usage_warning:  {usage_type, used, limit, plan}
      credits:        {credits_added, total_credits}
      streak:         {streak_days, total_articles}
      weekly_report:  {articles_read, reading_minutes, top_topics[], unseen_count, current_streak}
      breaking_news:  {article_title, source_name, article_id?, trust_score, topics?[]}
      broadcast:      {subject, message_html}
    """
    _require_admin(current_user)

    email_type = body.get("email_type", "").strip()
    if email_type not in _EMAIL_TYPE_LABELS:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown email_type. Valid: {', '.join(_EMAIL_TYPE_LABELS)}",
        )

    to_email: str | None = body.get("to_email") or None
    to_name: str | None = body.get("to_name") or None
    broadcast_all: bool = bool(body.get("broadcast_all", False))
    user_ids: list | None = body.get("user_ids")
    params: dict = body.get("params") or {}

    # ── Determine recipients ────────────────────────────────────────────────
    if to_email:
        # Test-mode: send to a single arbitrary address
        recipients = [(to_email, to_name or to_email.split("@")[0])]
    elif user_ids:
        result = await db.execute(
            select(User.email, User.name).where(
                User.id.in_([UUID(uid) for uid in user_ids])
            )
        )
        recipients = [(r.email, r.name) for r in result.all()]
    elif broadcast_all:
        result = await db.execute(
            select(User.email, User.name).where(User.email_verified.is_(True))
        )
        recipients = [(r.email, r.name) for r in result.all()]
    else:
        raise HTTPException(
            status_code=400,
            detail="Provide to_email, user_ids, or set broadcast_all=true",
        )

    if not recipients:
        return {"status": "no_recipients", "sent": 0}

    from app.services import email_service

    async def _dispatch(recip_email: str, recip_name: str | None) -> None:
        """Send one email of the requested type."""
        name = recip_name or None

        if email_type == "welcome":
            await email_service.send_welcome_email(recip_email, name)

        elif email_type == "announcement":
            feature_title = params.get("feature_title", "New Feature")
            feature_description = params.get("feature_description", "")
            cta_text = params.get("cta_text", "Try It Now")
            cta_url = params.get("cta_url") or None
            await email_service.send_feature_announcement_email(
                recip_email, name, feature_title, feature_description, cta_text, cta_url
            )

        elif email_type == "digest":
            articles = params.get("articles") or [
                {
                    "title": "Sample Article",
                    "source_name": "DukiNews",
                    "id": "demo",
                    "trust_score": 0.9,
                }
            ]
            await email_service.send_news_digest_email(recip_email, name, articles)

        elif email_type == "usage_warning":
            await email_service.send_usage_warning_email(
                recip_email,
                name,
                usage_type=params.get("usage_type", "summaries"),
                used=int(params.get("used", 45)),
                limit=int(params.get("limit", 50)),
                plan=params.get("plan", "free"),
            )

        elif email_type == "credits":
            await email_service.send_credits_purchase_email(
                recip_email,
                name,
                credits_added=int(params.get("credits_added", 100)),
                total_credits=int(params.get("total_credits", 100)),
            )

        elif email_type == "streak":
            await email_service.send_streak_milestone_email(
                recip_email,
                name,
                streak_days=int(params.get("streak_days", 7)),
                total_articles=int(params.get("total_articles", 30)),
            )

        elif email_type == "weekly_report":
            raw_topics = params.get("top_topics") or "AI, Technology"
            top_topics = (
                [t.strip() for t in raw_topics.split(",") if t.strip()]
                if isinstance(raw_topics, str)
                else list(raw_topics)
            )
            await email_service.send_weekly_reading_report_email(
                recip_email,
                name,
                articles_read=int(params.get("articles_read", 20)),
                reading_minutes=int(params.get("reading_minutes", 35)),
                top_topics=top_topics,
                unseen_count=int(params.get("unseen_count", 10)),
                current_streak=int(params.get("current_streak", 3)),
            )

        elif email_type == "breaking_news":
            raw_topics = params.get("topics") or ""
            topics_list = (
                [t.strip() for t in raw_topics.split(",") if t.strip()]
                if isinstance(raw_topics, str)
                else list(raw_topics)
            )
            await email_service.send_breaking_news_alert_email(
                recip_email,
                name,
                article_title=params.get("article_title", "Breaking News"),
                source_name=params.get("source_name", "DukiNews"),
                article_id=params.get("article_id", "demo"),
                trust_score=float(params.get("trust_score", 0.9)),
                topics=topics_list,
            )

        elif email_type == "broadcast":
            subject = params.get("subject", "Message from DukiNews")
            message_html = params.get("message_html", "<p>Hello from DukiNews!</p>")
            await email_service.send_admin_broadcast_email(
                recip_email, name, subject, message_html
            )

    async def _send_all(recips: list) -> None:
        for recip_email, recip_name in recips:
            try:
                await _dispatch(recip_email, recip_name)
            except Exception as exc:
                logger.error(
                    "Admin email send failed for %s (type=%s): %s",
                    recip_email,
                    email_type,
                    exc,
                )

    if len(recipients) == 1:
        # For single-recipient (test mode) run inline so the caller gets errors
        try:
            await _dispatch(recipients[0][0], recipients[0][1])
        except Exception as exc:
            logger.error("Test email failed: %s", exc)
            raise HTTPException(
                status_code=500, detail=f"Email send failed: {exc}"
            ) from exc
        return {"status": "sent", "recipients": 1, "email_type": email_type}

    # Broadcast: run in background
    background_tasks.add_task(_send_all, list(recipients))
    return {
        "status": "queued",
        "recipients": len(recipients),
        "email_type": email_type,
    }


# Keep the old broadcast endpoint as a thin alias for backwards compatibility
@router.post("/email/broadcast")
async def admin_email_broadcast(
    body: dict,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Legacy broadcast endpoint — delegates to /email/send (admin only)."""
    _require_admin(current_user)
    template = body.get("template", "broadcast")
    title = body.get("title", "").strip()
    email_body_text = body.get("body", "").strip()
    subject = body.get("subject", title).strip()

    mapped_type = "announcement" if template == "announcement" else "broadcast"
    params: dict = {}
    if mapped_type == "announcement":
        params = {
            "feature_title": title,
            "feature_description": email_body_text,
            "cta_text": body.get("cta_text", "Try It Now"),
            "cta_url": body.get("cta_url"),
        }
    else:
        params = {
            "subject": subject or title,
            "message_html": f"<p>{email_body_text}</p>",
        }

    new_body = {
        "email_type": mapped_type,
        "broadcast_all": not bool(body.get("user_ids")),
        "user_ids": body.get("user_ids"),
        "params": params,
    }
    return await admin_send_email(new_body, background_tasks, current_user, db)
