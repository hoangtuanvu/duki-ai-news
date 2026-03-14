"""Discovery API — proactive source recommendations from the curated web pool.

GET /api/v1/discovery/sources
  Recommends sources from the curated pool that the user hasn't tried yet,
  personalised to their reading interests.  Zero AI cost, Redis-cached 6h.

GET /api/v1/discovery/pool/stats   (admin-friendly)
  Returns basic stats about the pool (total, verified, by-language counts).
"""

import json
import logging
from collections import Counter
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func

from app.database import get_db
from app.api.deps import get_current_user
from app.models.user import User
from app.models.article import Article
from app.models.seen import UserArticleSeen
from app.models.source import Source
from app.models.source_pool import SourcePool
from app.services import personalization_service
from app.services import discovery_service

logger = logging.getLogger(__name__)

router = APIRouter()

_CACHE_TTL = 6 * 3600  # 6 hours


@router.get("/sources")
async def get_discovery_sources(
    limit: int = Query(default=8, ge=1, le=20),
    lang: Optional[str] = Query(
        default=None, description="Filter by language: 'en' or 'vi'"
    ),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return personalised source recommendations from the curated web pool.

    Sources are drawn from a hand-curated pool of ~120 quality news sites.
    The pool grows and is re-validated weekly via a Celery task.

    Algorithm (zero AI/LLM cost):
    1. Derive user's top topics from last-30-days reading history.
    2. Fall back to user's explicit preferred_topics if no history.
    3. Exclude URLs already in the ``sources`` table (already discoverable
       via the existing /personalization/suggested-sources endpoint).
    4. Score pool entries by (topic overlap + position bonus) × quality_score.
    5. Cache result in Redis for 6 hours.
    """
    from app.services.seen_service import get_redis

    limit = min(max(1, limit), 20)

    # ── 1. Load user preferences to derive effective language ────────────────
    pref = await personalization_service.get_or_create_preferences(current_user.id, db)

    # Auto-derive language from user preference when not explicitly provided.
    # This ensures Vietnamese-preference users see Vietnamese sources etc.
    effective_lang = lang or pref.preferred_summary_language or None
    cache_key = f"discovery_sources:{current_user.id}:{limit}:{effective_lang or 'all'}"

    # ── 2. Redis cache check ─────────────────────────────────────────────────
    try:
        r = await get_redis()
        cached = await r.get(cache_key)
        if cached:
            return json.loads(cached)
    except Exception:
        pass

    # ── 3. User's top topics from reading history ────────────────────────────
    cutoff = datetime.now(timezone.utc) - timedelta(days=30)

    topic_result = await db.execute(
        select(Article.topics)
        .join(UserArticleSeen, UserArticleSeen.article_id == Article.id)
        .where(
            UserArticleSeen.user_id == current_user.id,
            UserArticleSeen.seen_at >= cutoff,
            Article.topics.isnot(None),
        )
        .limit(200)
    )
    topic_counter: Counter = Counter()
    for (topics,) in topic_result.all():
        if isinstance(topics, list):
            for t in topics:
                topic_counter[t] += 1

    if topic_counter:
        top_topics = [t for t, _ in topic_counter.most_common(10)]
    else:
        # Fall back to explicitly followed topics
        top_topics = list(pref.preferred_topics or [])[:10]

    if not top_topics:
        response = {"sources": [], "based_on_topics": [], "pool_total": 0}
        return response

    # ── 3. Collect URLs already in the sources table ─────────────────────────
    existing_urls_result = await db.execute(select(Source.url))
    existing_urls: set[str] = {row[0] for row in existing_urls_result.all() if row[0]}

    # ── 4. Get matching pool sources ─────────────────────────────────────────
    sources = await discovery_service.get_matching_pool_sources(
        user_top_topics=top_topics,
        excluded_urls=existing_urls,
        db=db,
        limit=limit,
        language=effective_lang,
    )

    # Pool stats (total active entries)
    pool_count_result = await db.execute(
        select(func.count(SourcePool.id)).where(SourcePool.is_active == True)
    )
    pool_total = pool_count_result.scalar() or 0

    response = {
        "sources": sources,
        "based_on_topics": top_topics[:5],
        "pool_total": pool_total,
    }

    # ── 5. Cache ──────────────────────────────────────────────────────────────
    try:
        r = await get_redis()
        await r.set(cache_key, json.dumps(response), ex=_CACHE_TTL)
    except Exception:
        pass

    return response


@router.get("/pool/stats")
async def get_pool_stats(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return summary statistics about the source discovery pool."""
    total_result = await db.execute(select(func.count(SourcePool.id)))
    total = total_result.scalar() or 0

    verified_result = await db.execute(
        select(func.count(SourcePool.id)).where(SourcePool.verified == True)
    )
    verified = verified_result.scalar() or 0

    active_result = await db.execute(
        select(func.count(SourcePool.id)).where(SourcePool.is_active == True)
    )
    active = active_result.scalar() or 0

    lang_result = await db.execute(
        select(SourcePool.language, func.count(SourcePool.id)).group_by(
            SourcePool.language
        )
    )
    by_language = {lang: count for lang, count in lang_result.all()}

    return {
        "total": total,
        "active": active,
        "verified": verified,
        "by_language": by_language,
    }
