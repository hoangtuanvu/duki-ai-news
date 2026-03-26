"""Public API — unauthenticated endpoints for anonymous users."""

from typing import Optional
from uuid import UUID
from datetime import datetime, timezone, timedelta
from collections import Counter
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, desc, cast, literal, or_, text as sa_text
from sqlalchemy.dialects.postgresql import JSONB
import httpx
import re

from app.database import get_db
from app.api.deps import get_optional_user
from app.models.user import User
from app.models.article import Article, ArticleStatus
from app.models.summary import Summary, SummaryAngle
from app.models.source import Source
from app.schemas.article import ArticleResponse, UnseenResponse

router = APIRouter()


def _date_sort_key():
    """Sort by published_at when available, otherwise fallback to ingested_at."""
    return func.coalesce(Article.published_at, Article.ingested_at)


# All known topics used in the system
ALL_TOPICS = [
    "AI",
    "Machine Learning",
    "Robotics",
    "Healthcare",
    "Finance",
    "Climate",
    "Science",
    "Technology",
    "Business",
    "Education",
    "Security",
    "Space",
    "Energy",
    "Politics",
    "Startups",
    "Gaming",
    "Cryptocurrency",
    "Social Media",
    "Cloud Computing",
    "Data Science",
    "Mobile",
    "Open Source",
    "Privacy",
    "Sustainability",
]


def _article_to_response(
    article: Article,
    source_name: str = None,
    extractive: str = None,
    angles: list[str] = None,
) -> ArticleResponse:
    thumbnail_url = None
    reading_time = None
    if article.metadata_:
        thumbnail_url = article.metadata_.get("thumbnail_url")
        reading_time = article.metadata_.get("reading_time_minutes")
    return ArticleResponse(
        id=str(article.id),
        source_id=str(article.source_id),
        url=article.url,
        title=article.title,
        author=article.author,
        published_at=article.published_at,
        ingested_at=article.ingested_at,
        extractive_summary=extractive,
        thumbnail_url=thumbnail_url,
        reading_time_minutes=reading_time,
        trust_score=article.trust_score,
        is_paywalled=article.is_paywalled,
        status=article.status.value if article.status else "pending",
        source_name=source_name,
        angles_available=angles or [],
        is_bookmarked=False,
        topics=article.topics,
        relevance_score=None,
        recommendation_reasons=[],
    )


@router.get("/articles")
async def get_public_articles(
    limit: int = Query(30, ge=1, le=100),
    offset: int = Query(0, ge=0),
    topic: Optional[str] = Query(None, max_length=100),
    sort_by: str = Query("date", pattern="^(date|trust)$"),
    sort_order: str = Query("desc", pattern="^(asc|desc)$"),
    source_id: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    """Public feed — shows articles from global sources. No auth required.

    Supports topic filtering via query param.
    """
    # Only show articles from global (non-user-owned) sources
    query = (
        select(Article, Source.name)
        .join(Source, Article.source_id == Source.id)
        .where(
            Article.is_deleted == False,
            or_(
                Article.status.is_(None),
                Article.status != ArticleStatus.REMOVED,
            ),
            Source.user_id == None,  # global sources only
            Source.is_active == True,
        )
    )

    # Topic filter
    if topic:
        query = query.where(
            Article.topics.op("@>")(cast(literal(f'["{topic}"]'), JSONB))
        )

    # Source filter
    if source_id:
        query = query.where(Article.source_id == UUID(source_id))

    # Count total
    count_query = select(func.count()).select_from(query.subquery())
    total = (await db.execute(count_query)).scalar() or 0

    # Sorting
    if sort_by == "trust":
        order_col = Article.trust_score
    else:
        order_col = _date_sort_key()

    if sort_order == "asc":
        query = query.order_by(order_col.asc(), Article.id.asc())
    else:
        query = query.order_by(order_col.desc(), Article.id.desc())

    query = query.offset(offset).limit(limit)
    result = await db.execute(query)
    rows = result.all()

    # Batch fetch summaries
    article_ids = [article.id for article, _ in rows]
    summaries_by_article: dict = {}
    if article_ids:
        all_summaries = await db.execute(
            select(Summary.article_id, Summary.angle, Summary.text).where(
                Summary.article_id.in_(article_ids)
            )
        )
        for art_id, angle, text in all_summaries.all():
            if art_id not in summaries_by_article:
                summaries_by_article[art_id] = {"extractive": None, "angles": []}
            summaries_by_article[art_id]["angles"].append(angle.value)
            if angle == SummaryAngle.SUMMARY:
                summaries_by_article[art_id]["extractive"] = text

    articles = []
    for article, source_name in rows:
        summary_data = summaries_by_article.get(article.id, {})
        extractive = summary_data.get("extractive")
        angles = summary_data.get("angles", [])
        if not extractive and article.metadata_:
            extractive = article.metadata_.get("extractive_summary")
        articles.append(_article_to_response(article, source_name, extractive, angles))

    return UnseenResponse(
        articles=articles,
        total_unseen=total,
        has_more=(offset + limit) < total,
        next_offset=offset + len(articles),
    )


@router.get("/articles/{article_id}")
async def get_public_article(
    article_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    """Get public article detail. Only global-source articles are accessible."""
    result = await db.execute(
        select(Article, Source.name)
        .join(Source, Article.source_id == Source.id)
        .where(
            Article.id == article_id,
            Article.is_deleted == False,
            Source.user_id == None,
        )
    )
    row = result.one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Article not found")

    article, source_name = row

    summaries_result = await db.execute(
        select(Summary).where(Summary.article_id == article.id)
    )
    summaries = summaries_result.scalars().all()
    extractive = None
    angles = []
    for s in summaries:
        if s.angle == SummaryAngle.SUMMARY:
            extractive = s.text
        angles.append(s.angle.value)

    if not extractive and article.metadata_:
        extractive = article.metadata_.get("extractive_summary")

    return {
        **_article_to_response(article, source_name, extractive, angles).model_dump(),
        "plaintext": article.plaintext,
        "canonical_url": article.canonical_url,
    }


@router.get("/topics")
async def get_topics(
    db: AsyncSession = Depends(get_db),
):
    """Return all known topics with their article counts — single query via LATERAL unnest."""
    # Single query: unnest each article's topics JSONB array and count per topic.
    # This replaces a previous N+1 loop (one DB round-trip per topic).
    result = await db.execute(
        sa_text("""
            SELECT t.topic, COUNT(DISTINCT a.id)::int AS cnt
            FROM articles a
            JOIN sources s ON a.source_id = s.id
            CROSS JOIN LATERAL jsonb_array_elements_text(
                CASE
                    WHEN jsonb_typeof(a.topics) = 'array' THEN a.topics
                    ELSE '[]'::jsonb
                END
            ) AS t(topic)
            WHERE a.is_deleted = FALSE
              AND (a.status IS NULL OR a.status::text <> 'removed')
              AND s.user_id IS NULL
              AND s.is_active = TRUE
              AND t.topic = ANY(:topics)
            GROUP BY t.topic
        """),
        {"topics": ALL_TOPICS},
    )
    rows = result.fetchall()
    topic_counts = {row[0]: row[1] for row in rows if row[1] > 0}

    # Sort by count descending
    sorted_topics = sorted(topic_counts.items(), key=lambda x: x[1], reverse=True)
    return {
        "topics": [
            {"name": name, "article_count": count} for name, count in sorted_topics
        ],
        "all_topics": ALL_TOPICS,
    }


@router.get("/trends-summary")
async def get_public_trends_summary(
    limit: int = Query(10, ge=1, le=20),
    language: str = Query("en"),
    request: Request = None,
    db: AsyncSession = Depends(get_db),
):
    """AI overview of trending topics — rate-limited for unauthenticated users.

    Uses the same guest IP rate limit as article summaries (10/day).
    Returns a cached localStorage-friendly summary of today's hottest topics.
    """
    from app.api.deps import check_guest_limit
    from app.services import ai_service

    await check_guest_limit("summary", request)

    # Gather recent articles (last 7 days) from global sources
    since = datetime.now(timezone.utc) - timedelta(days=7)
    aq = (
        select(
            Article.topics,
            Article.title,
            Article.id,
            Article.url,
            Source.name,
            Article.ingested_at,
        )
        .join(Source, Source.id == Article.source_id, isouter=True)
        .where(
            Article.is_deleted == False,
            Article.status == ArticleStatus.READY,
            Article.ingested_at >= since,
            Source.user_id == None,
            Source.is_active == True,
        )
        .order_by(desc(Article.ingested_at))
        .limit(200)
    )
    aresult = await db.execute(aq)
    rows = aresult.all()

    topic_counts: Counter = Counter()
    topic_articles: dict[str, list[dict]] = {}
    for topics, title, aid, url, source_name, ingested_at in rows:
        if topics:
            for tp in topics:
                topic_counts[tp] += 1
                if tp not in topic_articles:
                    topic_articles[tp] = []
                if len(topic_articles[tp]) < 5:
                    topic_articles[tp].append(
                        {
                            "id": str(aid),
                            "title": title,
                            "url": url,
                            "source_name": source_name,
                            "published_at": ingested_at.isoformat()
                            if ingested_at
                            else None,
                        }
                    )

    top_topics = topic_counts.most_common(limit)
    if not top_topics:
        return {"summary": "", "trends": [], "total": 0}

    try:
        summary_text = await ai_service.generate_topics_summary(
            top_topics, topic_articles, language=language
        )
    except Exception:
        summary_text = ""

    trends = [
        {
            "topic": topic,
            "score": count,
            "article_count": count,
            "evidence_articles": topic_articles.get(topic, [])[:3],
        }
        for topic, count in top_topics
    ]

    return {"summary": summary_text, "trends": trends, "total": len(trends)}


@router.get("/trending")
async def get_trending(
    limit: int = Query(10, ge=1, le=30),
    db: AsyncSession = Depends(get_db),
):
    """Trending articles — highest trust, most recent, from global sources."""
    query = (
        select(Article, Source.name)
        .join(Source, Article.source_id == Source.id)
        .where(
            Article.is_deleted == False,
            Article.status != ArticleStatus.REMOVED,
            Source.user_id == None,
            Source.is_active == True,
            Article.trust_score != None,
        )
        # Trending: high trust + recent
        .order_by(
            desc(Article.trust_score),
            desc(Article.ingested_at),
        )
        .limit(limit)
    )
    result = await db.execute(query)
    rows = result.all()

    articles = []
    for article, source_name in rows:
        extractive = None
        if article.metadata_:
            extractive = article.metadata_.get("extractive_summary")
        articles.append(_article_to_response(article, source_name, extractive))

    return {"articles": articles}


@router.get("/articles/{article_id}/summary")
async def get_public_article_summary(
    request: Request,
    article_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    """Return the AI summary (summary angle) for a public article.

    Used by the guest trial feature — no authentication required.
    Only the 'summary' angle is served; all other angles require login.

    - Returns a stored summary immediately if available.
    - If not stored, generates one on-demand using the article plaintext.
    - IP-based rate limit: 10 generations per day per IP (backend backstop
      on top of the client-side 3/day localStorage limit).
    """
    from app.services.seen_service import get_redis
    from app.services import ai_service

    # Verify article exists and belongs to a global (non-user-owned) source
    article_result = await db.execute(
        select(Article)
        .join(Source, Article.source_id == Source.id)
        .where(
            Article.id == article_id,
            Article.is_deleted == False,
            Source.user_id == None,
        )
    )
    article = article_result.scalar_one_or_none()
    if not article:
        raise HTTPException(status_code=404, detail="Article not found")

    # Try to return a stored summary first (fast path)
    summary_result = await db.execute(
        select(Summary.text, Summary.model, Summary.confidence).where(
            Summary.article_id == article_id,
            Summary.angle == SummaryAngle.SUMMARY,
        )
    )
    row = summary_result.one_or_none()
    if row:
        text, model, confidence = row
        return {
            "article_id": str(article_id),
            "angle": "summary",
            "text": text,
            "model": model,
            "confidence": confidence,
            "cached": True,
        }

    # No stored summary — generate on-demand with IP rate limiting
    if not article.plaintext or len(article.plaintext.strip()) < 100:
        raise HTTPException(
            status_code=404,
            detail="Article content not yet available for summarization",
        )

    # ── IP rate limit ──────────────────────────────────────────────────────
    # 10 on-demand generations per day per IP (backend backstop).
    # The client-side localStorage limit is 3/day, but this prevents API abuse.
    client_ip = (
        request.headers.get("X-Forwarded-For", "").split(",")[0].strip()
        or request.headers.get("X-Real-IP", "")
        or (request.client.host if request.client else "unknown")
    )
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    rate_key = f"guest_summary_gen:{client_ip}:{today}"
    DAILY_LIMIT = 10

    try:
        r = await get_redis()
        current = await r.incr(rate_key)
        if current == 1:
            # New key — set 25-hour TTL to guarantee it expires by next day
            await r.expire(rate_key, 90000)
        if current > DAILY_LIMIT:
            raise HTTPException(
                status_code=429,
                detail="Daily guest summary limit reached. Sign up for unlimited access.",
                headers={"Retry-After": "86400"},
            )
    except HTTPException:
        raise
    except Exception:
        # Redis unavailable — allow the request rather than blocking users
        pass

    # ── Generate summary ───────────────────────────────────────────────────
    result = await ai_service.multi_angle_summary(
        article.plaintext, SummaryAngle.SUMMARY, language="en"
    )
    if not result:
        raise HTTPException(
            status_code=503, detail="AI summary temporarily unavailable"
        )

    summary_text, _ = result

    # Persist so subsequent requests hit the fast path
    new_summary = Summary(
        article_id=article_id,
        angle=SummaryAngle.SUMMARY,
        language="en",
        text=summary_text,
        model="on-demand",
        confidence=None,
    )
    db.add(new_summary)
    try:
        await db.commit()
    except Exception:
        await db.rollback()
        # Non-fatal — still return the generated text

    return {
        "article_id": str(article_id),
        "angle": "summary",
        "text": summary_text,
        "model": "on-demand",
        "confidence": None,
        "cached": False,
    }


@router.get("/sources")
async def get_public_sources(
    db: AsyncSession = Depends(get_db),
):
    """List global (non-user-owned) sources."""
    result = await db.execute(
        select(Source)
        .where(
            Source.user_id == None,
            Source.is_active == True,
        )
        .order_by(Source.name)
    )
    sources = result.scalars().all()
    return [
        {
            "id": str(s.id),
            "name": s.name,
            "url": s.url,
            "health_score": s.health_score,
        }
        for s in sources
    ]


@router.get("/check-embed")
async def check_embed(
    url: str = Query(..., description="Article URL to check for iframe embedding"),
):
    """
    Check whether a URL allows iframe embedding by inspecting X-Frame-Options
    and Content-Security-Policy response headers via a HEAD request.
    Returns { allowed: bool }.
    """
    # Validate URL looks like http(s)
    if not re.match(r"^https?://", url, re.IGNORECASE):
        return {"allowed": False}

    try:
        async with httpx.AsyncClient(
            follow_redirects=True,
            timeout=5.0,
            headers={"User-Agent": "Mozilla/5.0 (compatible; DukiNewsBot/1.0)"},
        ) as client:
            response = await client.head(url)

        xfo = response.headers.get("x-frame-options", "").upper().strip()
        csp = response.headers.get("content-security-policy", "").lower()

        # X-Frame-Options: DENY or SAMEORIGIN both block cross-origin embedding
        if xfo in ("DENY", "SAMEORIGIN"):
            return {"allowed": False}

        # CSP frame-ancestors 'none' or 'self' blocks embedding
        if "frame-ancestors" in csp:
            if "'none'" in csp or "frame-ancestors 'self'" in csp:
                return {"allowed": False}

        return {"allowed": True}
    except Exception:
        # If the check fails (timeout, DNS error, etc.) assume allowed
        # so the iframe still attempts to load with the 8-second fallback
        return {"allowed": True}
