"""Notification service — automated notification generation for user engagement."""

import logging
from datetime import datetime, timedelta, timezone
from uuid import UUID

from sqlalchemy import select, func, desc
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.notification import Notification, NotificationType
from app.models.article import Article, ArticleStatus
from app.models.source import Source
from app.models.seen import UserArticleSeen
from app.models.user import User
from app.models.reading_streak import ReadingStreak
from app.models.user_preference import UserPreference

logger = logging.getLogger(__name__)


async def create_welcome_notification(user_id: UUID, db: AsyncSession):
    """Send a welcome notification to a newly registered user."""
    notif = Notification(
        user_id=user_id,
        type=NotificationType.WELCOME.value,
        title="Welcome to DukiNews! 🎉",
        body=(
            "Your AI-powered news feed is ready. "
            "Add your favorite sources, explore trending articles, "
            "and let AI help you stay informed. "
            "Start by reading your first article to begin your reading streak!"
        ),
        action_url="/feed",
    )
    db.add(notif)


async def create_usage_warning(user: User, usage_type: str, db: AsyncSession):
    """Warn user when they're approaching AI usage limits.

    Args:
        usage_type: 'summary' or 'qa'
    """
    from app.services.usage_service import get_plan_limit, get_qa_plan_limit

    plan = user.plan or "free"
    if usage_type == "summary":
        limit = get_plan_limit(plan)
        used = user.ai_usage_count or 0
        label = "AI summary"
    else:
        limit = get_qa_plan_limit(plan)
        used = user.qa_usage_count or 0
        label = "Q&A"

    remaining = limit - used
    threshold = max(1, int(limit * 0.2))  # Warn at 20% remaining

    if remaining > threshold or remaining <= 0:
        return  # Not at warning level or already exceeded

    # Avoid duplicate warnings: check if a recent warning exists
    cutoff = datetime.now(timezone.utc) - timedelta(hours=24)
    existing = await db.execute(
        select(Notification.id).where(
            Notification.user_id == user.id,
            Notification.type == NotificationType.USAGE_WARNING.value,
            Notification.created_at >= cutoff,
        ).limit(1)
    )
    if existing.scalar_one_or_none():
        return

    notif = Notification(
        user_id=user.id,
        type=NotificationType.USAGE_WARNING.value,
        title=f"{label} usage alert",
        body=(
            f"You have {remaining} {label} requests remaining this month "
            f"({used}/{limit} used). Upgrade your plan for more capacity."
        ),
        action_url="/pricing",
    )
    db.add(notif)


async def create_daily_digest(user_id: UUID, db: AsyncSession) -> bool:
    """Generate a personalized daily digest notification for a user.

    Returns True if digest was created, False if no relevant articles.
    """
    # Avoid duplicate digests: check if one was already sent today
    today_start = datetime.now(timezone.utc).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    existing = await db.execute(
        select(Notification.id).where(
            Notification.user_id == user_id,
            Notification.type == NotificationType.AI_NEWS_DIGEST.value,
            Notification.created_at >= today_start,
        ).limit(1)
    )
    if existing.scalar_one_or_none():
        return False

    # Get unseen articles from last 24h, prioritized by trust score
    cutoff = datetime.now(timezone.utc) - timedelta(hours=24)
    seen_result = await db.execute(
        select(UserArticleSeen.article_id).where(
            UserArticleSeen.user_id == user_id
        )
    )
    seen_ids = {row[0] for row in seen_result.all()}

    # Load user preferences for topic filtering
    pref_result = await db.execute(
        select(UserPreference).where(UserPreference.user_id == user_id)
    )
    user_pref = pref_result.scalar_one_or_none()

    query = (
        select(Article.id, Article.title, Article.trust_score, Source.name)
        .join(Source, Article.source_id == Source.id)
        .where(
            Article.is_deleted == False,
            Article.status == ArticleStatus.READY,
            Article.ingested_at >= cutoff,
        )
    )

    if seen_ids:
        query = query.where(Article.id.notin_(seen_ids))

    # Apply user's preferred topics if available
    if user_pref and user_pref.preferred_topics and user_pref.personalization_enabled:
        from sqlalchemy import or_, literal, cast
        from sqlalchemy.dialects.postgresql import JSONB as JSONB_TYPE

        topic_conditions = [
            Article.topics.op("@>")(cast(literal(f'["{t}"]'), JSONB_TYPE))
            for t in user_pref.preferred_topics
        ]
        query = query.where(or_(Article.topics == None, *topic_conditions))

    query = query.order_by(desc(Article.trust_score)).limit(5)
    result = await db.execute(query)
    rows = result.all()

    if not rows:
        return False

    # Build digest body
    lines = []
    for i, (art_id, title, score, source_name) in enumerate(rows, 1):
        source_label = f" ({source_name})" if source_name else ""
        lines.append(f"{i}. {title or 'Untitled'}{source_label}")

    body = "Your personalized news digest:\n\n" + "\n".join(lines)
    body += f"\n\n{len(rows)} unseen article{'s' if len(rows) != 1 else ''} waiting for you."

    notif = Notification(
        user_id=user_id,
        type=NotificationType.AI_NEWS_DIGEST.value,
        title=f"📰 Your Daily Digest — {len(rows)} stories",
        body=body,
        action_url="/feed",
    )
    db.add(notif)
    return True


async def create_breaking_news_alert(
    article: Article, source_name: str, db: AsyncSession
):
    """Alert users about a high-impact breaking news article.

    Only triggers for articles with trust_score >= 0.8.
    Only notifies users whose preferred topics overlap with the article's topics,
    or users who have personalization disabled (they get everything).
    """
    if (article.trust_score or 0) < 0.8:
        return

    article_topics = set(article.topics or [])

    # Get all users with their preferences
    user_result = await db.execute(select(User.id))
    user_ids = [row[0] for row in user_result.all()]

    notified = 0
    for uid in user_ids:
        pref_result = await db.execute(
            select(UserPreference).where(UserPreference.user_id == uid)
        )
        user_pref = pref_result.scalar_one_or_none()

        # Skip if personalization is on AND article topics don't match user interests
        if user_pref and user_pref.personalization_enabled:
            user_topics = set(user_pref.preferred_topics or [])
            blocked_topics = set(user_pref.blocked_topics or [])

            # Skip if any article topic is in blocked topics
            if article_topics & blocked_topics:
                continue

            # Skip if user has preferred topics but none match
            if user_topics and not (article_topics & user_topics):
                continue

        notif = Notification(
            user_id=uid,
            type=NotificationType.BREAKING_NEWS.value,
            title=f"🔥 {article.title or 'Breaking News'}",
            body=f"From {source_name}: {article.title}",
            action_url=f"/article/{article.id}",
        )
        db.add(notif)
        notified += 1

    logger.info(
        "Breaking news alert sent to %d users (of %d total) for article %s",
        notified,
        len(user_ids),
        article.id,
    )


async def create_streak_notification(
    user_id: UUID, streak: ReadingStreak, db: AsyncSession
):
    """Notify user about reading streak milestones."""
    milestones = {3, 7, 14, 30, 50, 100, 365}
    current = streak.current_streak

    if current not in milestones:
        return

    notif = Notification(
        user_id=user_id,
        type=NotificationType.STREAK.value,
        title=f"🔥 {current}-day reading streak!",
        body=f"You've read articles {current} days in a row. Keep it up!",
        action_url="/feed",
    )
    db.add(notif)


async def create_re_engagement_notification(user_id: UUID, db: AsyncSession) -> bool:
    """Send a re-engagement notification to inactive users (no reads in 3+ days).

    Returns True if notification was created.
    """
    # Check last activity
    last_seen = await db.execute(
        select(func.max(UserArticleSeen.seen_at)).where(
            UserArticleSeen.user_id == user_id
        )
    )
    last_activity = last_seen.scalar_one_or_none()

    if last_activity is None:
        return False  # Never read — welcome notification handles this

    days_inactive = (datetime.now(timezone.utc) - last_activity).days
    if days_inactive < 3:
        return False  # Still active

    # Avoid spamming: max one re-engagement per week
    week_ago = datetime.now(timezone.utc) - timedelta(days=7)
    existing = await db.execute(
        select(Notification.id).where(
            Notification.user_id == user_id,
            Notification.type == NotificationType.RE_ENGAGEMENT.value,
            Notification.created_at >= week_ago,
        ).limit(1)
    )
    if existing.scalar_one_or_none():
        return False

    # Count unseen articles
    seen_ids_result = await db.execute(
        select(UserArticleSeen.article_id).where(
            UserArticleSeen.user_id == user_id
        )
    )
    seen_ids = {row[0] for row in seen_ids_result.all()}

    unseen_query = select(func.count()).select_from(Article).where(
        Article.is_deleted == False,
        Article.status != ArticleStatus.REMOVED,
    )
    if seen_ids:
        unseen_query = unseen_query.where(Article.id.notin_(seen_ids))
    unseen_count = (await db.execute(unseen_query)).scalar() or 0

    if unseen_count == 0:
        return False

    notif = Notification(
        user_id=user_id,
        type=NotificationType.RE_ENGAGEMENT.value,
        title="📬 You have unread news",
        body=f"{unseen_count} article{'s' if unseen_count != 1 else ''} waiting for you. Don't miss out!",
        action_url="/feed",
    )
    db.add(notif)
    return True


async def run_scheduled_notifications(db: AsyncSession):
    """Run all scheduled notification jobs. Called by the background loop."""
    user_result = await db.execute(select(User.id))
    user_ids = [row[0] for row in user_result.all()]

    digest_count = 0
    re_engage_count = 0

    for uid in user_ids:
        try:
            if await create_daily_digest(uid, db):
                digest_count += 1
            if await create_re_engagement_notification(uid, db):
                re_engage_count += 1
        except Exception as e:
            logger.error("Notification generation failed for user %s: %s", uid, e)

    if digest_count or re_engage_count:
        logger.info(
            "Scheduled notifications: %d digests, %d re-engagement",
            digest_count,
            re_engage_count,
        )
