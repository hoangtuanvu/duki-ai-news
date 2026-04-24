"""Celery worker for feed ingestion."""

import asyncio
import logging
import celery.schedules
from celery import Celery
from celery.signals import worker_process_init, worker_process_shutdown
from app.config import settings

logger = logging.getLogger(__name__)

_TASK_LOOP: asyncio.AbstractEventLoop | None = None


def _get_task_loop() -> asyncio.AbstractEventLoop:
    """Reuse one event loop per worker process.

    Using asyncio.run() per task creates a new loop each time. Async DB pools
    may then hand out connections created on a different loop, which causes
    "Future attached to a different loop" and asyncpg interface errors.
    """
    global _TASK_LOOP

    if _TASK_LOOP is None or _TASK_LOOP.is_closed():
        _TASK_LOOP = asyncio.new_event_loop()
        asyncio.set_event_loop(_TASK_LOOP)
    return _TASK_LOOP


def _run_async(coro):
    loop = _get_task_loop()
    return loop.run_until_complete(coro)


@worker_process_init.connect
def _on_worker_process_init(**_kwargs):
    """Reset inherited DB pool state after Celery prefork."""
    try:
        from app.database import engine

        engine.sync_engine.dispose(close=False)
    except Exception as exc:
        logger.warning("Worker DB pool reset failed: %s", exc)

    # Ensure this process starts with a fresh, dedicated event loop.
    global _TASK_LOOP
    if _TASK_LOOP is not None and not _TASK_LOOP.is_closed():
        _TASK_LOOP.close()
    _TASK_LOOP = asyncio.new_event_loop()
    asyncio.set_event_loop(_TASK_LOOP)


@worker_process_shutdown.connect
def _on_worker_process_shutdown(**_kwargs):
    global _TASK_LOOP
    if _TASK_LOOP is not None and not _TASK_LOOP.is_closed():
        _TASK_LOOP.close()
    _TASK_LOOP = None


celery_app = Celery(
    "duki_news",
    broker=settings.CELERY_BROKER_URL or settings.REDIS_URL,
    backend=settings.CELERY_BROKER_URL or settings.REDIS_URL,
)

celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="UTC",
    enable_utc=True,
)


def _email_transport_ready(task_name: str) -> bool:
    """Return True if an email transport is configured; log a clear error if not.

    Call this at the top of every email-sending async function so misconfiguration
    is immediately visible in worker logs rather than swallowed per-user.
    """
    from app.services.email_service import get_email_transport_diagnostic

    diag = get_email_transport_diagnostic()
    if not diag["transport_configured"]:
        logger.error(
            "[%s] No email transport configured (active_transport=%r). "
            "Emails cannot be sent. "
            "Set GMAIL_REFRESH_TOKEN (+ GOOGLE_CLIENT_ID/SECRET) or SMTP_HOST in the environment.",
            task_name,
            diag["active_transport"],
        )
        return False
    logger.debug("[%s] Email transport active: %s", task_name, diag["active_transport"])
    return True


@celery_app.task(bind=True, max_retries=3, default_retry_delay=60)
def ingest_source_task(self, source_id: str, latest_only: bool = True):
    """Fetch + dedup + store new articles for one source."""
    try:
        _run_async(_ingest_source(source_id, latest_only=latest_only))
    except Exception as exc:
        raise self.retry(exc=exc)


async def _ingest_source(source_id: str, *, latest_only: bool = True):
    from uuid import UUID
    from app.database import AsyncSessionLocal
    from app.models.source import Source
    from app.services import ingestion_service
    from sqlalchemy import select

    async with AsyncSessionLocal() as db:
        try:
            result = await db.execute(
                select(Source).where(Source.id == UUID(source_id))
            )
            source = result.scalar_one_or_none()
            if not source:
                logger.error("Source %s not found", source_id)
                return

            articles = await ingestion_service.ingest_source(
                source,
                db,
                latest_only=latest_only,
            )
            await db.commit()
            logger.info("Ingested %d articles from source %s", len(articles), source_id)

            # Trigger breaking news alerts for high-trust new articles
            if articles:
                from app.services.notification_service import create_breaking_news_alert

                source_name = source.name or source.url or ""
                high_trust = [a for a in articles if (a.trust_score or 0) >= 0.8]
                for article in high_trust:
                    try:
                        await create_breaking_news_alert(article, source_name, db)
                        await db.commit()
                    except Exception as notif_err:
                        await db.rollback()
                        logger.warning(
                            "Breaking news alert failed for article %s: %s",
                            article.id,
                            notif_err,
                        )
        except Exception as e:
            await db.rollback()
            logger.error("Ingestion failed for source %s: %s", source_id, e)
            raise


@celery_app.task
def ingest_all_sources_task():
    """Ingest all active sources."""
    _run_async(_ingest_all())


async def _ingest_all():
    from datetime import datetime, timezone
    from app.database import AsyncSessionLocal
    from app.models.source import Source
    from app.services import ingestion_service
    from sqlalchemy import select

    async with AsyncSessionLocal() as db:
        result = await db.execute(select(Source).where(Source.is_active.is_(True)))
        sources = result.scalars().all()

    now = datetime.now(timezone.utc)
    for source in sources:
        is_backed_off, _age_hours, _min_wait_hours = (
            ingestion_service.source_is_in_backoff(
                source,
                now=now,
            )
        )
        if is_backed_off:
            continue
        ingest_source_task.delay(str(source.id), latest_only=True)


@celery_app.task
def send_daily_digest_task():
    """Send daily news digest emails to all users with unseen articles."""
    _run_async(_send_daily_digest())


async def _send_daily_digest():
    from datetime import datetime, timezone
    from sqlalchemy import select
    from app.database import AsyncSessionLocal
    from app.models.user import User
    from app.models.user_preference import UserPreference
    from app.services.email_service import send_news_digest_email
    from app.services.notification_service import (
        create_daily_digest,
        get_daily_digest_articles_for_user,
    )

    if not _email_transport_ready("send_daily_digest"):
        return

    now_utc = datetime.now(timezone.utc)

    async with AsyncSessionLocal() as db:
        users = (
            (await db.execute(select(User).where(User.email_verified.is_(True))))
            .scalars()
            .all()
        )

        for user in users:
            try:
                # Check user email digest preference
                pref_result = await db.execute(
                    select(UserPreference).where(UserPreference.user_id == user.id)
                )
                pref = pref_result.scalar_one_or_none()

                # Skip if user has disabled digest emails
                digest_enabled = (
                    pref.email_digest_enabled
                    if pref and pref.email_digest_enabled is not None
                    else True
                )
                if not digest_enabled:
                    logger.debug("Digest disabled for %s — skipping", user.email)
                    continue

                # Check if current UTC hour matches the user's preferred digest hour
                preferred_hour = (
                    pref.email_digest_hour
                    if pref and pref.email_digest_hour is not None
                    else 7
                )
                if now_utc.hour != preferred_hour:
                    logger.debug(
                        "Digest skipped for %s: now=%d UTC, preferred=%d UTC",
                        user.email,
                        now_utc.hour,
                        preferred_hour,
                    )
                    continue

                _locale, articles = await get_daily_digest_articles_for_user(
                    user.id,
                    db,
                    limit=10,
                    lookback_hours=24,
                )

                if not articles:
                    logger.debug(
                        "No unseen articles in last 24h for %s — skipping digest",
                        user.email,
                    )
                    continue

                # Commit in-app notification BEFORE sending email so the
                # duplicate-check prevents re-sending if the email then fails.
                # If the notification already exists for today (dedup), skip
                # this user entirely to avoid duplicate emails.
                try:
                    created = await create_daily_digest(user.id, db)
                    if not created:
                        logger.debug(
                            "Digest already sent today for %s — skipping", user.email
                        )
                        continue
                    await db.commit()
                    logger.info("Created in-app digest notification for %s", user.email)
                except Exception as notif_err:
                    await db.rollback()
                    logger.warning(
                        "In-app digest notification failed for %s: %s",
                        user.email,
                        notif_err,
                    )
                    continue

                await send_news_digest_email(
                    user.email,
                    user.name,
                    articles,
                    user.locale,
                )
                logger.info(
                    "Sent digest email to %s (%d articles)", user.email, len(articles)
                )
            except Exception as e:
                logger.error("Failed to send digest to %s: %s", user.email, e)


@celery_app.task
def check_streak_milestones_task():
    """Check all users for streak milestones and send congratulation emails."""
    _run_async(_check_streak_milestones())


async def _check_streak_milestones():
    from sqlalchemy import select
    from app.database import AsyncSessionLocal
    from app.models.user import User
    from app.models.user_preference import UserPreference
    from app.models.reading_streak import ReadingStreak
    from app.services.email_service import send_streak_milestone_email
    from app.services.notification_service import (
        create_streak_milestone_notification,
        _STREAK_MILESTONE_DAYS,
    )

    if not _email_transport_ready("check_streak_milestones"):
        return

    async with AsyncSessionLocal() as db:
        streaks = (await db.execute(select(ReadingStreak))).scalars().all()

        for streak in streaks:
            if streak.current_streak not in _STREAK_MILESTONE_DAYS:
                continue
            try:
                user_result = await db.execute(
                    select(User).where(User.id == streak.user_id)
                )
                user = user_result.scalar_one_or_none()
                if not user or not user.email_verified:
                    continue

                pref_result = await db.execute(
                    select(UserPreference).where(UserPreference.user_id == user.id)
                )
                pref = pref_result.scalar_one_or_none()
                streak_alerts_enabled = (
                    pref.email_streak_alerts_enabled
                    if pref and pref.email_streak_alerts_enabled is not None
                    else True
                )

                # In-app notification (always, regardless of email pref)
                notif_created = await create_streak_milestone_notification(
                    user.id, streak.current_streak, db
                )
                if notif_created:
                    await db.commit()

                # Email only if enabled
                if streak_alerts_enabled and notif_created:
                    await send_streak_milestone_email(
                        user.email,
                        user.name,
                        streak.current_streak,
                        streak.total_articles_read or 0,
                        user.locale,
                    )
                    logger.info(
                        "Streak milestone email sent to %s (%d days)",
                        user.email,
                        streak.current_streak,
                    )
            except Exception as e:
                logger.error(
                    "Streak milestone failed for user %s: %s", streak.user_id, e
                )


@celery_app.task
def send_weekly_report_task():
    """Send weekly reading report to users who have opted in."""
    _run_async(_send_weekly_report())


@celery_app.task
def send_weekly_intelligence_digest_task():
    """Create weekly in-app intelligence digests for eligible users."""
    _run_async(_send_weekly_intelligence_digest())


async def _send_weekly_intelligence_digest():
    from app.database import AsyncSessionLocal
    from app.services.notification_service import run_weekly_intelligence_digest

    # Weekly intelligence digest is in-app only (no email transport needed).
    # No transport pre-check required here.
    async with AsyncSessionLocal() as db:
        try:
            delivered = await run_weekly_intelligence_digest(db)
            logger.info("Weekly intelligence digest delivered to %d users", delivered)
        except Exception as exc:
            await db.rollback()
            logger.error("Weekly intelligence digest task failed: %s", exc)


async def _send_weekly_report():
    from datetime import datetime, timedelta, timezone
    from collections import Counter
    from sqlalchemy import select, func, exists as sa_exists
    from app.database import AsyncSessionLocal
    from app.models.user import User
    from app.models.user_preference import UserPreference
    from app.models.reading_streak import ReadingStreak
    from app.models.seen import UserArticleSeen
    from app.models.article import Article, ArticleStatus
    from app.services.email_service import send_weekly_reading_report_email

    if not _email_transport_ready("send_weekly_report"):
        return

    now_utc = datetime.now(timezone.utc)
    week_ago = now_utc - timedelta(days=7)

    async with AsyncSessionLocal() as db:
        users = (
            (await db.execute(select(User).where(User.email_verified.is_(True))))
            .scalars()
            .all()
        )

        for user in users:
            try:
                pref_result = await db.execute(
                    select(UserPreference).where(UserPreference.user_id == user.id)
                )
                pref = pref_result.scalar_one_or_none()
                weekly_enabled = pref.email_weekly_report_enabled if pref else False
                if not weekly_enabled:
                    continue

                # Reading activity last 7 days
                seen_result = await db.execute(
                    select(UserArticleSeen).where(
                        UserArticleSeen.user_id == user.id,
                        UserArticleSeen.seen_at >= week_ago,
                    )
                )
                seen_rows = seen_result.scalars().all()
                articles_read = len(seen_rows)
                reading_minutes = sum((s.dwell_seconds or 0) for s in seen_rows) // 60

                if articles_read == 0:
                    continue

                # Top topics
                article_ids = [s.article_id for s in seen_rows]
                articles_result = await db.execute(
                    select(Article.topics).where(Article.id.in_(article_ids))
                )
                all_topics: list[str] = []
                for (topics,) in articles_result.all():
                    all_topics.extend(topics or [])
                top_topics = [t for t, _ in Counter(all_topics).most_common(5)]

                # Current streak
                streak_result = await db.execute(
                    select(ReadingStreak).where(ReadingStreak.user_id == user.id)
                )
                streak = streak_result.scalar_one_or_none()
                current_streak = streak.current_streak if streak else 0

                # Unseen count via NOT EXISTS (avoids unbounded notin_ params)
                unseen_subq = select(UserArticleSeen.article_id).where(
                    UserArticleSeen.user_id == user.id,
                    UserArticleSeen.article_id == Article.id,
                )
                unseen_result = await db.execute(
                    select(func.count(Article.id)).where(
                        Article.is_deleted.is_(False),
                        Article.status == ArticleStatus.READY,
                        ~sa_exists(unseen_subq),
                    )
                )
                unseen_count = unseen_result.scalar_one() or 0

                await send_weekly_reading_report_email(
                    user.email,
                    user.name,
                    articles_read,
                    reading_minutes,
                    top_topics,
                    unseen_count,
                    current_streak,
                    user.locale,
                )
                logger.info("Weekly report sent to %s", user.email)
            except Exception as e:
                logger.error("Weekly report failed for %s: %s", user.email, e)


@celery_app.task
def send_reengagement_emails_task():
    """Send re-engagement emails to users inactive for 2+ days."""
    _run_async(_send_reengagement_emails())


async def _send_reengagement_emails():
    from datetime import datetime, timedelta, timezone
    from sqlalchemy import select, desc, func, exists as sa_exists
    from app.database import AsyncSessionLocal
    from app.models.user import User
    from app.models.seen import UserArticleSeen
    from app.models.article import Article, ArticleStatus
    from app.services.email_service import send_reengagement_email
    from app.services.notification_service import create_re_engagement_notification

    if not _email_transport_ready("send_reengagement_emails"):
        return

    now_utc = datetime.now(timezone.utc)
    two_days_ago = now_utc - timedelta(days=2)
    seven_days_ago = now_utc - timedelta(days=7)

    async with AsyncSessionLocal() as db:
        users = (
            (await db.execute(select(User).where(User.email_verified.is_(True))))
            .scalars()
            .all()
        )

        for user in users:
            try:
                # Check when user last was active
                last_seen_result = await db.execute(
                    select(func.max(UserArticleSeen.seen_at)).where(
                        UserArticleSeen.user_id == user.id
                    )
                )
                last_seen_at = last_seen_result.scalar_one_or_none()

                # Only re-engage users inactive for 2-7 days (not totally churned)
                if not last_seen_at:
                    continue
                if last_seen_at > two_days_ago:
                    continue  # Active recently, skip
                if last_seen_at < seven_days_ago:
                    continue  # Too long gone, don't spam

                days_away = (now_utc - last_seen_at).days

                # Count unseen articles via NOT EXISTS (avoids unbounded notin_ params)
                unseen_subq = select(UserArticleSeen.article_id).where(
                    UserArticleSeen.user_id == user.id,
                    UserArticleSeen.article_id == Article.id,
                )
                unseen_result = await db.execute(
                    select(func.count(Article.id)).where(
                        Article.is_deleted.is_(False),
                        Article.status == ArticleStatus.READY,
                        ~sa_exists(unseen_subq),
                    )
                )
                unseen_count = unseen_result.scalar_one() or 0

                if unseen_count < 5:
                    continue  # Not enough content to re-engage with

                # Dedup: create_re_engagement_notification enforces max once per 7 days.
                # Only send email if the in-app notification was created (not a duplicate).
                notif_created = await create_re_engagement_notification(user.id, db)
                if not notif_created:
                    logger.debug(
                        "Re-engagement notification already sent recently for %s — skipping",
                        user.email,
                    )
                    continue
                await db.commit()

                # Top recent titles via NOT EXISTS
                top_result = await db.execute(
                    select(Article.title)
                    .where(
                        Article.is_deleted.is_(False),
                        Article.status == ArticleStatus.READY,
                        ~sa_exists(unseen_subq),
                    )
                    .order_by(desc(Article.trust_score))
                    .limit(3)
                )
                top_titles = [row[0] for row in top_result.all() if row[0]]

                await send_reengagement_email(
                    user.email,
                    user.name,
                    days_away,
                    unseen_count,
                    top_titles,
                    user.locale,
                )
                logger.info(
                    "Re-engagement email sent to %s (away %d days)",
                    user.email,
                    days_away,
                )
            except Exception as e:
                logger.error("Re-engagement email failed for %s: %s", user.email, e)


@celery_app.task
def refresh_discovery_pool_task():
    """Re-seed the discovery pool and validate feed URLs (runs weekly)."""
    _run_async(_refresh_discovery_pool())


async def _refresh_discovery_pool():
    from app.database import AsyncSessionLocal
    from app.services.discovery_service import seed_discovery_pool, validate_pool_feeds

    async with AsyncSessionLocal() as db:
        try:
            added = await seed_discovery_pool(db)
            stats = await validate_pool_feeds(db, batch_size=20)
            await db.commit()
            logger.info(
                "Discovery pool refresh: +%d seeded, verified=%s failed=%s",
                added,
                stats.get("verified", 0),
                stats.get("failed", 0),
            )
        except Exception as e:
            await db.rollback()
            logger.error("Discovery pool refresh failed: %s", e)


# Celery beat schedule
celery_app.conf.beat_schedule = {
    "ingest-all-sources": {
        "task": "app.workers.ingestion_worker.ingest_all_sources_task",
        "schedule": settings.INGESTION_INTERVAL_MINUTES * 60,
    },
    # Runs every hour — only sends to users whose digest_hour matches current UTC hour
    "send-daily-digest": {
        "task": "app.workers.ingestion_worker.send_daily_digest_task",
        "schedule": celery.schedules.crontab(minute=0),  # every hour on the hour
    },
    # Check streak milestones once per day (8am UTC)
    "check-streak-milestones": {
        "task": "app.workers.ingestion_worker.check_streak_milestones_task",
        "schedule": celery.schedules.crontab(hour=8, minute=0),
    },
    # Weekly reading report — every Sunday 9am UTC
    "send-weekly-report": {
        "task": "app.workers.ingestion_worker.send_weekly_report_task",
        "schedule": celery.schedules.crontab(hour=9, minute=0, day_of_week=0),
    },
    "send-weekly-intelligence-digest": {
        "task": "app.workers.ingestion_worker.send_weekly_intelligence_digest_task",
        "schedule": celery.schedules.crontab(
            hour=settings.RETENTION_WEEKLY_DIGEST_HOUR,
            minute=settings.RETENTION_WEEKLY_DIGEST_MINUTE,
            day_of_week=settings.RETENTION_WEEKLY_DIGEST_DAY,
        ),
    },
    # Re-engagement emails — daily at 10am UTC
    "send-reengagement-emails": {
        "task": "app.workers.ingestion_worker.send_reengagement_emails_task",
        "schedule": celery.schedules.crontab(hour=10, minute=0),
    },
    "refresh-discovery-pool": {
        # Re-seeds new curated entries and validates feed URLs weekly (Mon 3am UTC)
        "task": "app.workers.ingestion_worker.refresh_discovery_pool_task",
        "schedule": celery.schedules.crontab(hour=3, minute=0, day_of_week=1),
    },
}
