"""Celery worker for generating summaries + anchors."""

import logging
from celery import Celery
from app.workers.ingestion_worker import celery_app

logger = logging.getLogger(__name__)


@celery_app.task
def generate_summaries_task(article_id: str):
    """Generate all angle summaries + anchors for one article."""
    import asyncio
    asyncio.run(_generate_summaries(article_id))


async def _generate_summaries(article_id: str):
    from uuid import UUID
    from app.database import AsyncSessionLocal
    from app.models.article import Article, ArticleStatus
    from app.models.summary import Summary, SummaryAngle
    from app.services import ai_service, anchor_service
    from sqlalchemy import select

    async with AsyncSessionLocal() as db:
        try:
            result = await db.execute(select(Article).where(Article.id == UUID(article_id)))
            article = result.scalar_one_or_none()
            if not article or not article.plaintext:
                return

            for angle in [SummaryAngle.SUMMARY, SummaryAngle.CONTEXT, SummaryAngle.IMPLICATIONS]:
                # Skip if summary already exists
                existing = await db.execute(
                    select(Summary).where(
                        Summary.article_id == article.id,
                        Summary.angle == angle,
                    )
                )
                if existing.scalar_one_or_none():
                    continue

                result_data = await ai_service.multi_angle_summary(article.plaintext, angle)
                if not result_data:
                    continue

                summary_text, paragraphs_used = result_data
                summary = Summary(
                    article_id=article.id,
                    angle=angle,
                    text=summary_text,
                    model="gpt-4-turbo",
                    prompt_template=f"multi_angle_{angle.value}_v1",
                    source_offsets=paragraphs_used,
                    confidence=0.85,
                )
                db.add(summary)
                await db.flush()

                # Build anchors for this summary
                await anchor_service.build_anchors_for_summary(summary.id, db)

            article.status = ArticleStatus.READY
            await db.commit()
            logger.info("Generated summaries for article %s", article_id)
        except Exception as e:
            await db.rollback()
            logger.error("Summary generation failed for article %s: %s", article_id, e)
