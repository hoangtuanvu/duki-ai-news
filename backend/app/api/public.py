"""Public API — unauthenticated endpoints for anonymous users."""

from typing import Optional
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, desc, cast, literal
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

# All known topics used in the system
ALL_TOPICS = [
    "AI", "Machine Learning", "Robotics", "Healthcare", "Finance",
    "Climate", "Science", "Technology", "Business", "Education",
    "Security", "Space", "Energy", "Politics", "Startups",
    "Gaming", "Cryptocurrency", "Social Media", "Cloud Computing",
    "Data Science", "Mobile", "Open Source", "Privacy", "Sustainability",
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
            Article.status != ArticleStatus.REMOVED,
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
        order_col = Article.ingested_at

    if sort_order == "asc":
        query = query.order_by(order_col.asc())
    else:
        query = query.order_by(order_col.desc())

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
        articles.append(
            _article_to_response(article, source_name, extractive, angles)
        )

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
    """Return all known topics with their article counts."""
    # Count articles per topic from the JSONB topics column
    topic_counts: dict[str, int] = {}
    for topic in ALL_TOPICS:
        count_result = await db.execute(
            select(func.count())
            .select_from(Article)
            .join(Source, Article.source_id == Source.id)
            .where(
                Article.is_deleted == False,
                Article.status != ArticleStatus.REMOVED,
                Source.user_id == None,
                Source.is_active == True,
                Article.topics.op("@>")(cast(literal(f'["{topic}"]'), JSONB)),
            )
        )
        count = count_result.scalar() or 0
        if count > 0:
            topic_counts[topic] = count

    # Sort by count descending
    sorted_topics = sorted(topic_counts.items(), key=lambda x: x[1], reverse=True)
    return {
        "topics": [
            {"name": name, "article_count": count}
            for name, count in sorted_topics
        ],
        "all_topics": ALL_TOPICS,
    }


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
        articles.append(
            _article_to_response(article, source_name, extractive)
        )

    return {"articles": articles}


@router.get("/sources")
async def get_public_sources(
    db: AsyncSession = Depends(get_db),
):
    """List global (non-user-owned) sources."""
    result = await db.execute(
        select(Source).where(
            Source.user_id == None,
            Source.is_active == True,
        ).order_by(Source.name)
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
async def check_embed(url: str = Query(..., description="Article URL to check for iframe embedding")):
    """
    Check whether a URL allows iframe embedding by inspecting X-Frame-Options
    and Content-Security-Policy response headers via a HEAD request.
    Returns { allowed: bool }.
    """
    # Validate URL looks like http(s)
    if not re.match(r'^https?://', url, re.IGNORECASE):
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
