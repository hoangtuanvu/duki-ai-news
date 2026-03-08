"""Celery worker for feed ingestion."""

import logging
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
            result = await db.execute(select(Source).where(Source.id == UUID(source_id)))
            source = result.scalar_one_or_none()
            if not source:
                logger.error("Source %s not found", source_id)
                return

            articles = await ingestion_service.ingest_source(
                source, db, latest_only=latest_only,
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


# Celery beat schedule
celery_app.conf.beat_schedule = {
    "ingest-all-sources": {
        "task": "app.workers.ingestion_worker.ingest_all_sources_task",
        "schedule": settings.INGESTION_INTERVAL_MINUTES * 60,
    },
}
