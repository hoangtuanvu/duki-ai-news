"""Celery worker for feed ingestion."""

import logging
import celery.schedules
from celery import Celery
from app.config import settings

logger = logging.getLogger(__name__)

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


@celery_app.task(bind=True, max_retries=3, default_retry_delay=60)
def ingest_source_task(self, source_id: str, latest_only: bool = True):
    """Fetch + dedup + store new articles for one source."""
    import asyncio

    asyncio.run(_ingest_source(source_id, latest_only=latest_only))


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
        except Exception as e:
            await db.rollback()
            logger.error("Ingestion failed for source %s: %s", source_id, e)
            raise


@celery_app.task
def ingest_all_sources_task():
    """Ingest all active sources."""
    import asyncio

    asyncio.run(_ingest_all())


async def _ingest_all():
    from app.database import AsyncSessionLocal
    from app.models.source import Source
    from sqlalchemy import select

    async with AsyncSessionLocal() as db:
        result = await db.execute(select(Source).where(Source.is_active == True))
        sources = result.scalars().all()

    for source in sources:
        ingest_source_task.delay(str(source.id), latest_only=True)


@celery_app.task
def send_daily_digest_task():
    """Send daily news digest emails to all users with unseen articles."""
    import asyncio

    asyncio.run(_send_daily_digest())


async def _send_daily_digest():
    from datetime import datetime, timedelta, timezone
    from sqlalchemy import select, desc
    from app.database import AsyncSessionLocal
    from app.models.user import User
    from app.models.article import Article, ArticleStatus
    from app.models.source import Source
    from app.models.seen import UserArticleSeen
    from app.services.email_service import send_news_digest_email

    async with AsyncSessionLocal() as db:
        users = (
            (await db.execute(select(User).where(User.email_verified == True)))
            .scalars()
            .all()
        )

        cutoff = datetime.now(timezone.utc) - timedelta(hours=24)

        for user in users:
            try:
                # Get article IDs this user has already seen
                seen_result = await db.execute(
                    select(UserArticleSeen.article_id).where(
                        UserArticleSeen.user_id == user.id
                    )
                )
                seen_ids = {row[0] for row in seen_result.all()}

                # Fetch unseen articles from the last 24 hours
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

                query = query.order_by(desc(Article.trust_score)).limit(10)
                result = await db.execute(query)
                rows = result.all()

                if not rows:
                    continue

                articles = [
                    {
                        "title": title or "Untitled",
                        "source_name": source_name or "",
                        "id": str(art_id),
                        "trust_score": trust_score or 0,
                    }
                    for art_id, title, trust_score, source_name in rows
                ]

                await send_news_digest_email(user.email, user.name, articles)
                logger.info(
                    "Sent digest email to %s (%d articles)", user.email, len(articles)
                )

                # Create matching in-app notification
                from app.services.notification_service import create_daily_digest

                try:
                    created = await create_daily_digest(user.id, db)
                    if created:
                        await db.commit()
                        logger.info(
                            "Created in-app digest notification for %s", user.email
                        )
                except Exception as notif_err:
                    await db.rollback()
                    logger.warning(
                        "In-app digest failed for %s: %s", user.email, notif_err
                    )
            except Exception as e:
                logger.error("Failed to send digest to %s: %s", user.email, e)


@celery_app.task
def refresh_discovery_pool_task():
    """Re-seed the discovery pool and validate feed URLs (runs weekly)."""
    import asyncio

    asyncio.run(_refresh_discovery_pool())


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
    "send-daily-digest": {
        "task": "app.workers.ingestion_worker.send_daily_digest_task",
        "schedule": celery.schedules.crontab(hour=7, minute=0),
    },
    "refresh-discovery-pool": {
        # Re-seeds new curated entries and validates feed URLs weekly (Mon 3am UTC)
        "task": "app.workers.ingestion_worker.refresh_discovery_pool_task",
        "schedule": celery.schedules.crontab(hour=3, minute=0, day_of_week=1),
    },
}
