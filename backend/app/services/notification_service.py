"""Notification service — automated notification generation for user engagement."""

import json
import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID
from collections import Counter

from sqlalchemy import select, func, desc, text as sa_text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.notification import Notification, NotificationType
from app.models.article import Article, ArticleStatus
from app.models.source import Source
from app.models.seen import UserArticleSeen
from app.models.user import User
from app.models.reading_streak import ReadingStreak
from app.models.user_preference import UserPreference

logger = logging.getLogger(__name__)


def _normalize_locale(locale: str | None) -> str:
    raw = (locale or "en").strip().lower()
    if raw.startswith("vi"):
        return "vi"
    return "en"


def _text(locale: str, en: str, vi: str) -> str:
    return vi if locale == "vi" else en


_VIETNAMESE_CHAR_RE = re.compile(
    r"[ăâđêôơưĂÂĐÊÔƠƯáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]"
)
_VIETNAMESE_WORD_HINTS = {
    "được",
    "và",
    "của",
    "trong",
    "cho",
    "với",
    "sau",
    "năm",
    "thị",
    "trường",
    "mức",
    "giá",
    "đồng",
}


def _is_probably_vietnamese(text: str | None) -> bool:
    if not text:
        return False
    if _VIETNAMESE_CHAR_RE.search(text):
        return True
    lowered = f" {text.lower()} "
    return any(f" {word} " in lowered for word in _VIETNAMESE_WORD_HINTS)


def _article_matches_locale(locale: str, title: str | None, metadata: Any) -> bool:
    meta_lang = ""
    if isinstance(metadata, dict):
        value = metadata.get("language") or metadata.get("lang")
        if isinstance(value, str):
            meta_lang = value.strip().lower()

    if meta_lang.startswith("vi"):
        return locale == "vi"
    if meta_lang.startswith("en"):
        return locale == "en"

    is_vi = _is_probably_vietnamese(title)
    if locale == "vi":
        return is_vi
    return not is_vi


async def get_daily_digest_articles_for_user(
    user_id: UUID,
    db: AsyncSession,
    *,
    limit: int = 5,
    lookback_hours: int = 24,
) -> tuple[str, list[dict[str, Any]]]:
    """Return locale + personalized unseen digest articles for a user."""
    user_result = await db.execute(select(User).where(User.id == user_id))
    user = user_result.scalar_one_or_none()
    locale = _normalize_locale(user.locale if user else "en")

    cutoff = datetime.now(timezone.utc) - timedelta(hours=lookback_hours)
    seen_result = await db.execute(
        select(UserArticleSeen.article_id).where(UserArticleSeen.user_id == user_id)
    )
    seen_ids = {row[0] for row in seen_result.all()}

    pref_result = await db.execute(
        select(UserPreference).where(UserPreference.user_id == user_id)
    )
    user_pref = pref_result.scalar_one_or_none()

    query = (
        select(
            Article.id,
            Article.title,
            Article.trust_score,
            Source.name,
            Article.metadata_,
        )
        .join(Source, Article.source_id == Source.id)
        .where(
            Article.is_deleted.is_(False),
            Article.status == ArticleStatus.READY,
            Article.ingested_at >= cutoff,
        )
    )

    if seen_ids:
        query = query.where(Article.id.notin_(seen_ids))

    if user_pref and user_pref.preferred_topics and user_pref.personalization_enabled:
        from sqlalchemy import or_, literal, cast
        from sqlalchemy.dialects.postgresql import JSONB as JSONB_TYPE

        topic_conditions = [
            Article.topics.op("@>")(cast(literal(f'["{t}"]'), JSONB_TYPE))
            for t in user_pref.preferred_topics
        ]
        query = query.where(or_(Article.topics.is_(None), *topic_conditions))

    # Pull a wider candidate set, then apply locale-aware filtering in Python.
    query = query.order_by(desc(Article.trust_score)).limit(max(limit * 4, 20))
    result = await db.execute(query)
    rows = result.all()

    if not rows:
        return locale, []

    articles = [
        {
            "id": str(art_id),
            "title": title or _text(locale, "Untitled", "Chưa đặt tên"),
            "source_name": source_name or "",
            "trust_score": trust_score or 0,
            "url": f"/article/{art_id}",
            "metadata": metadata or {},
        }
        for art_id, title, trust_score, source_name, metadata in rows
    ]

    locale_matched = [
        article
        for article in articles
        if _article_matches_locale(
            locale, article.get("title"), article.get("metadata")
        )
    ]
    chosen = locale_matched if locale_matched else articles

    for item in chosen:
        if "metadata" in item:
            del item["metadata"]
    return locale, chosen[:limit]


async def create_welcome_notification(user_id: UUID, db: AsyncSession):
    """Send a welcome notification to a newly registered user."""
    user_result = await db.execute(select(User).where(User.id == user_id))
    user = user_result.scalar_one_or_none()
    locale = _normalize_locale(user.locale if user else None)

    title = _text(locale, "Welcome to DukiNews! 🎉", "Chào mừng đến DukiNews! 🎉")
    body = _text(
        locale,
        (
            "Your AI-powered news feed is ready. "
            "Add your favorite sources, explore trending articles, "
            "and let AI help you stay informed. "
            "Start by reading your first article to begin your reading streak!"
        ),
        (
            "Bảng tin AI của bạn đã sẵn sàng. "
            "Thêm các nguồn yêu thích, khám phá bài xu hướng "
            "và để AI giúp bạn luôn cập nhật tin tức. "
            "Đọc bài viết đầu tiên để bắt đầu chuỗi đọc liên tiếp!"
        ),
    )
    notif = Notification(
        user_id=user_id,
        type=NotificationType.WELCOME.value,
        title=title,
        body=body,
        action_url="/feed",
    )
    db.add(notif)


async def create_usage_warning(user: User, usage_type: str, db: AsyncSession):
    """Warn user when their remaining credits are low.

    Args:
        usage_type: The action that triggered the warning (for cost context).
    """
    balance = max(0, int(user.credits_balance or 0))
    if balance > 10:
        return

    locale = _normalize_locale(user.locale if user else None)
    if usage_type == "qa":
        action_label = _text(locale, "Q&A", "Hỏi đáp")
        action_cost = settings.CREDIT_COST_QA
    elif usage_type == "newsforge":
        action_label = _text(locale, "NewsForge", "NewsForge")
        action_cost = settings.CREDIT_COST_NEWSFORGE
    elif usage_type == "smart_digest":
        action_label = _text(locale, "Smart Digest", "Smart Digest")
        action_cost = settings.CREDIT_COST_SMART_DIGEST
    else:
        action_label = _text(locale, "AI summary", "Tóm tắt AI")
        action_cost = settings.CREDIT_COST_SUMMARY

    # Avoid duplicate warnings: check if a recent warning exists
    cutoff = datetime.now(timezone.utc) - timedelta(hours=24)
    existing = await db.execute(
        select(Notification.id)
        .where(
            Notification.user_id == user.id,
            Notification.type == NotificationType.USAGE_WARNING.value,
            Notification.created_at >= cutoff,
        )
        .limit(1)
    )
    if existing.scalar_one_or_none():
        return

    title = _text(locale, "Low credits alert", "Cảnh báo sắp hết credit")
    body = _text(
        locale,
        (
            f"You have {balance} credits remaining. "
            f"Each {action_label} request costs {action_cost} credit"
            f"{'s' if action_cost != 1 else ''}. "
            "Top up to continue using AI features."
        ),
        (
            f"Bạn còn {balance} credit. "
            f"Mỗi lần {action_label} tốn {action_cost} credit. "
            "Nạp thêm để tiếp tục dùng các tính năng AI."
        ),
    )

    notif = Notification(
        user_id=user.id,
        type=NotificationType.USAGE_WARNING.value,
        title=title,
        body=body,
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
        select(Notification.id)
        .where(
            Notification.user_id == user_id,
            Notification.type == NotificationType.AI_NEWS_DIGEST.value,
            Notification.created_at >= today_start,
        )
        .limit(1)
    )
    if existing.scalar_one_or_none():
        return False

    locale, articles = await get_daily_digest_articles_for_user(
        user_id,
        db,
        limit=5,
        lookback_hours=24,
    )
    if not articles:
        return False

    lines = []
    for i, article in enumerate(articles, 1):
        source_name = article.get("source_name")
        source_label = f" ({source_name})" if source_name else ""
        lines.append(f"{i}. {article.get('title')}{source_label}")

    body = _text(
        locale,
        "Your personalized news digest:\n\n",
        "Bản tin dành riêng cho bạn:\n\n",
    ) + "\n".join(lines)
    body += _text(
        locale,
        f"\n\n{len(articles)} unseen article{'s' if len(articles) != 1 else ''} waiting for you.",
        f"\n\n{len(articles)} bài viết chưa đọc đang chờ bạn.",
    )

    payload = {
        "articles": [
            {
                "id": item["id"],
                "title": item["title"],
                "source_name": item.get("source_name", ""),
                "url": item["url"],
            }
            for item in articles
        ]
    }

    notif = Notification(
        user_id=user_id,
        type=NotificationType.AI_NEWS_DIGEST.value,
        title=_text(
            locale,
            f"📰 Your Daily Digest — {len(articles)} stories",
            f"📰 Bản tin AI — {len(articles)} bài viết",
        ),
        body=body,
        action_url=articles[0]["url"],
        metadata_=json.dumps(payload, ensure_ascii=False),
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
    Also sends email alerts to users who have email_breaking_news_enabled=True.
    """
    if (article.trust_score or 0) < 0.8:
        return

    article_topics = set(article.topics or [])

    # Fetch all verified users
    user_result = await db.execute(
        select(User.id, User.email, User.name, User.locale).where(
            User.email_verified.is_(True)
        )
    )
    user_rows = user_result.all()
    if not user_rows:
        return

    user_ids = [row[0] for row in user_rows]

    # Batch-fetch all preferences in ONE query (eliminates N+1)
    pref_result = await db.execute(
        select(UserPreference).where(UserPreference.user_id.in_(user_ids))
    )
    prefs_by_user: dict = {p.user_id: p for p in pref_result.scalars().all()}

    notified = 0
    email_sent = 0
    # Cap email sending to avoid hammering the transport for large user bases
    _MAX_BREAKING_EMAILS_PER_ARTICLE = 200

    for uid, user_email, user_name, user_locale in user_rows:
        user_pref = prefs_by_user.get(uid)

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
            title=f"🔴 {article.title or 'Breaking News'}",
            body=f"From {source_name}: {article.title}",
            action_url=f"/article/{article.id}",
        )
        db.add(notif)
        notified += 1

        # Send email if user has opted in (honour per-article cap)
        breaking_email_enabled = (
            user_pref.email_breaking_news_enabled
            if user_pref and user_pref.email_breaking_news_enabled is not None
            else False
        )
        if (
            breaking_email_enabled
            and user_email
            and email_sent < _MAX_BREAKING_EMAILS_PER_ARTICLE
        ):
            try:
                from app.services.email_service import send_breaking_news_alert_email

                await send_breaking_news_alert_email(
                    email=user_email,
                    name=user_name,
                    article_title=article.title or "Breaking News",
                    source_name=source_name,
                    article_id=str(article.id),
                    trust_score=article.trust_score or 0.0,
                    topics=list(article_topics),
                    locale=user_locale,
                )
                email_sent += 1
            except Exception as e:
                logger.error("Breaking news email failed for user %s: %s", uid, e)

    logger.info(
        "Breaking news alert: %d in-app, %d emails (of %d users) for article %s",
        notified,
        email_sent,
        len(user_rows),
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
        select(Notification.id)
        .where(
            Notification.user_id == user_id,
            Notification.type == NotificationType.RE_ENGAGEMENT.value,
            Notification.created_at >= week_ago,
        )
        .limit(1)
    )
    if existing.scalar_one_or_none():
        return False

    # Count unseen articles
    seen_ids_result = await db.execute(
        select(UserArticleSeen.article_id).where(UserArticleSeen.user_id == user_id)
    )
    seen_ids = {row[0] for row in seen_ids_result.all()}

    unseen_query = (
        select(func.count())
        .select_from(Article)
        .where(
            Article.is_deleted.is_(False),
            Article.status != ArticleStatus.REMOVED,
        )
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


_STREAK_MILESTONE_DAYS = {3, 7, 14, 30, 50, 100, 365}


def _start_of_utc_week(now: datetime) -> datetime:
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
    return midnight - timedelta(days=midnight.weekday())


async def _weekly_digest_already_sent(
    user_id: UUID, week_start: datetime, db: AsyncSession
) -> bool:
    result = await db.execute(
        sa_text(
            """
            SELECT id
            FROM retention_delivery_log
            WHERE user_id = :user_id
              AND delivery_type = 'weekly_digest'
              AND delivered_at >= :week_start
            LIMIT 1
            """
        ),
        {"user_id": str(user_id), "week_start": week_start},
    )
    return result.first() is not None


async def _record_retention_delivery(
    *,
    user_id: UUID,
    delivery_type: str,
    payload: dict[str, Any],
    db: AsyncSession,
) -> None:
    await db.execute(
        sa_text(
            """
            INSERT INTO retention_delivery_log (user_id, delivery_type, payload)
            VALUES (:user_id, :delivery_type, CAST(:payload AS JSONB))
            """
        ),
        {
            "user_id": str(user_id),
            "delivery_type": delivery_type,
            "payload": json.dumps(payload, ensure_ascii=False),
        },
    )


async def _build_weekly_digest_payload(
    user_id: UUID, locale: str, db: AsyncSession
) -> dict[str, Any] | None:
    now_utc = datetime.now(timezone.utc)
    week_ago = now_utc - timedelta(days=7)

    seen_week_result = await db.execute(
        select(UserArticleSeen.article_id).where(
            UserArticleSeen.user_id == user_id,
            UserArticleSeen.seen_at >= week_ago,
        )
    )
    seen_week_ids = [row[0] for row in seen_week_result.all()]
    if not seen_week_ids:
        return None

    topics_result = await db.execute(
        select(Article.topics).where(Article.id.in_(seen_week_ids))
    )
    topic_counter: Counter[str] = Counter()
    for (topics,) in topics_result.all():
        for topic in topics or []:
            topic_counter[topic] += 1

    top_topics = [topic for topic, _count in topic_counter.most_common(3)]

    seen_all_result = await db.execute(
        select(UserArticleSeen.article_id).where(UserArticleSeen.user_id == user_id)
    )
    seen_all_ids = {row[0] for row in seen_all_result.all()}

    unseen_query = select(func.count(Article.id)).where(
        Article.is_deleted.is_(False),
        Article.status == ArticleStatus.READY,
    )
    if seen_all_ids:
        unseen_query = unseen_query.where(Article.id.notin_(seen_all_ids))
    unseen_count = (await db.execute(unseen_query)).scalar_one() or 0

    articles_read = len(seen_week_ids)
    if articles_read == 0 and unseen_count == 0:
        return None

    topics_line = (
        ", ".join(top_topics)
        if top_topics
        else _text(locale, "No dominant topic yet", "Chưa có chủ đề nổi bật")
    )

    title = _text(locale, "Weekly Intelligence Brief", "Tổng hợp trí tuệ tuần")
    body = _text(
        locale,
        (
            f"You read {articles_read} articles this week. "
            f"Top topics: {topics_line}. "
            f"{unseen_count} unseen stories are waiting for your next session."
        ),
        (
            f"Bạn đã đọc {articles_read} bài trong tuần này. "
            f"Chủ đề nổi bật: {topics_line}. "
            f"Hiện còn {unseen_count} bài chưa đọc đang chờ bạn."
        ),
    )

    metadata = {
        "kind": "weekly_digest",
        "articles_read": articles_read,
        "top_topics": top_topics,
        "unseen_count": unseen_count,
    }
    return {
        "title": title,
        "body": body,
        "action_url": "/feed",
        "metadata": metadata,
    }


async def run_weekly_intelligence_digest(db: AsyncSession) -> int:
    """Create weekly in-app intelligence digests and audit deliveries."""
    now_utc = datetime.now(timezone.utc)
    week_start = _start_of_utc_week(now_utc)

    users_result = await db.execute(
        select(User.id, User.locale).where(User.email_verified.is_(True))
    )
    users = users_result.all()

    delivered = 0
    for user_id, user_locale in users:
        locale = _normalize_locale(user_locale)
        if await _weekly_digest_already_sent(user_id, week_start, db):
            continue

        payload = await _build_weekly_digest_payload(user_id, locale, db)
        if not payload:
            continue

        notif = Notification(
            user_id=user_id,
            type=NotificationType.AI_NEWS_DIGEST.value,
            title=payload["title"],
            body=payload["body"],
            action_url=payload["action_url"],
            metadata_=json.dumps(payload["metadata"], ensure_ascii=False),
        )
        db.add(notif)

        await _record_retention_delivery(
            user_id=user_id,
            delivery_type="weekly_digest",
            payload=payload["metadata"],
            db=db,
        )
        delivered += 1

    if delivered:
        await db.commit()
    return delivered


async def create_streak_milestone_notification(
    user_id: UUID, streak_days: int, db: AsyncSession
) -> bool:
    """Create an in-app notification for a streak milestone.

    Returns True if created, False if already sent for this milestone.
    """
    if streak_days not in _STREAK_MILESTONE_DAYS:
        return False

    # Avoid duplicate — one per milestone level ever
    existing = await db.execute(
        select(Notification.id)
        .where(
            Notification.user_id == user_id,
            Notification.type == NotificationType.STREAK.value,
            Notification.title.like(f"%{streak_days}-Day%"),
        )
        .limit(1)
    )
    if existing.scalar_one_or_none():
        return False

    badge_map = {
        3: "First Streak 🙌",
        7: "Keep It Up 🔥",
        14: "You're on Fire 🔥🔥",
        30: "Incredible 🏆",
        50: "Elite Reader 🌟",
        100: "Legend 👑",
        365: "365-Day Champion 🌟👑",
    }
    badge = badge_map.get(streak_days, "Well Done!")

    notif = Notification(
        user_id=user_id,
        type=NotificationType.STREAK.value,
        title=f"🔥 {streak_days}-Day Reading Streak — {badge}",
        body=(
            f"You've reached a {streak_days}-day reading streak on DukiNews! "
            "Keep reading daily to unlock the next milestone."
        ),
        action_url="/feed",
    )
    db.add(notif)
    return True
