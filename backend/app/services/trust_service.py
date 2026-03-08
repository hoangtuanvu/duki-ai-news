"""Compute a 0–1 health score for a source from automated signals."""

import logging
from datetime import datetime, timedelta, timezone
from uuid import UUID
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from app.models.source import Source
from app.models.article import Article

logger = logging.getLogger(__name__)

WEIGHTS = {
    "fetch_success_rate": 0.40,
    "update_cadence": 0.25,
    "paywall_frequency": 0.20,
    "error_ratio": 0.15,
}


async def compute_health(source_id: UUID, db: AsyncSession) -> float:
    """Compute and persist health score for a source."""
    result = await db.execute(select(Source).where(Source.id == source_id))
    source = result.scalar_one_or_none()
    if not source:
        return 0.0

    signals = {}

    # Fetch success rate (direct from source)
    signals["fetch_success_rate"] = source.fetch_success_rate or 0.5

    # Update cadence: sources that publish recently score higher
    seven_days_ago = datetime.now(timezone.utc) - timedelta(days=7)
    article_count = await db.execute(
        select(func.count(Article.id)).where(
            Article.source_id == source_id,
            Article.ingested_at >= seven_days_ago,
        )
    )
    count = article_count.scalar() or 0
    signals["update_cadence"] = min(1.0, count / 7.0)  # 1+ articles/day = 1.0

    # Paywall frequency
    total = await db.execute(
        select(func.count(Article.id)).where(Article.source_id == source_id)
    )
    paywalled = await db.execute(
        select(func.count(Article.id)).where(
            Article.source_id == source_id,
            Article.is_paywalled == True,
        )
    )
    total_count = total.scalar() or 1
    paywall_count = paywalled.scalar() or 0
    signals["paywall_frequency"] = 1.0 - (paywall_count / total_count)

    # Error ratio
    max_errors = 100
    signals["error_ratio"] = max(0.0, 1.0 - (source.error_count or 0) / max_errors)

    score = sum(signals.get(k, 0.5) * w for k, w in WEIGHTS.items())
    score = round(min(1.0, max(0.0, score)), 3)

    source.health_score = score
    return score
