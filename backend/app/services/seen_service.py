"""Two-layer seen check: Redis Bloom (fast/approximate) → Postgres (exact)."""

import logging
from uuid import UUID
from typing import Optional
import redis.asyncio as redis
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from app.config import settings
from app.models.seen import UserArticleSeen

logger = logging.getLogger(__name__)

_redis: Optional[redis.Redis] = None


async def get_redis() -> redis.Redis:
    global _redis
    if _redis is None:
        _redis = redis.from_url(settings.REDIS_URL, decode_responses=True)
    return _redis


def _bloom_key(user_id: UUID) -> str:
    return f"seen:{user_id}"


async def _ensure_bloom(r: redis.Redis, key: str):
    """Create bloom filter if it doesn't exist."""
    try:
        await r.execute_command("BF.INFO", key)
    except redis.ResponseError:
        await r.execute_command(
            "BF.RESERVE",
            key,
            str(settings.BLOOM_ERROR_RATE),
            str(settings.BLOOM_CAPACITY),
        )


async def is_seen(user_id: UUID, article_id: UUID, url: str, db: AsyncSession) -> bool:
    """Returns True if the article is definitely seen. False = probably unseen."""
    try:
        r = await get_redis()
        key = _bloom_key(user_id)
        await _ensure_bloom(r, key)
        # Fast path: Redis Bloom filter
        exists = await r.execute_command("BF.EXISTS", key, url)
        if exists:
            return True
    except Exception as e:
        logger.warning("Redis bloom check failed, falling back to DB: %s", e)

    # Exact path: Postgres
    result = await db.execute(
        select(UserArticleSeen).where(
            UserArticleSeen.user_id == user_id,
            UserArticleSeen.article_id == article_id,
        )
    )
    return result.scalar_one_or_none() is not None


async def mark_seen(
    user_id: UUID,
    article_id: UUID,
    url: str,
    db: AsyncSession,
    device: Optional[str] = None,
    method: str = "app",
):
    """Add to bloom AND exact log."""
    # Redis bloom
    try:
        r = await get_redis()
        key = _bloom_key(user_id)
        await _ensure_bloom(r, key)
        await r.execute_command("BF.ADD", key, url)
    except Exception as e:
        logger.warning("Redis bloom add failed: %s", e)

    # Postgres exact record
    existing = await db.execute(
        select(UserArticleSeen).where(
            UserArticleSeen.user_id == user_id,
            UserArticleSeen.article_id == article_id,
        )
    )
    if existing.scalar_one_or_none() is None:
        record = UserArticleSeen(
            user_id=user_id,
            article_id=article_id,
            device=device,
            method=method,
        )
        db.add(record)


async def get_seen_article_ids(user_id: UUID, db: AsyncSession) -> set[UUID]:
    """Get all seen article IDs for a user (for feed filtering)."""
    result = await db.execute(
        select(UserArticleSeen.article_id).where(UserArticleSeen.user_id == user_id)
    )
    return {row[0] for row in result.all()}
