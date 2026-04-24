from uuid import UUID
from typing import Optional
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from openai import RateLimitError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.exc import IntegrityError
from sqlalchemy import select, func, desc, asc, or_, literal, cast, case
from sqlalchemy.dialects.postgresql import JSONB
from app.database import get_db
from app.api.deps import get_current_user, get_optional_user, check_guest_limit
from app.models.user import User
from app.models.article import Article, ArticleStatus
from app.models.summary import Summary, SummaryAngle
from app.models.source import Source
from app.models.bookmark import Bookmark
from app.models.user_preference import UserPreference
from app.models.subscription import UserSourceSubscription
from app.models.reading_streak import ReadingStreak
from app.services import seen_service
from app.schemas.article import (
    ArticleResponse,
    UnseenResponse,
    MarkSeenRequest,
    DigestPreviewCard,
    DigestPreviewResponse,
)
from app.config import settings
import logging

router = APIRouter()
logger = logging.getLogger(__name__)


_RANKING_BLEND_WEIGHTS = {
    "trust": 0.25,
    "recency": 0.20,
    "topic_match": 0.35,
    "behavior": 0.20,
}


def _is_summary_cache_current(summary: Summary) -> bool:
    """Return True when cached summary matches current model + prompt version."""
    return (summary.model or "") == settings.OPENAI_MODEL and (
        summary.prompt_template or ""
    ) == settings.SUMMARY_CACHE_VERSION


async def _persist_summary(
    db: AsyncSession,
    *,
    article_id: UUID,
    summary_angle: SummaryAngle,
    language: str,
    text: str,
    source_offsets: list[int],
    confidence: float = 0.85,
) -> Summary:
    """Persist summary in a way that supports both modern and legacy DB constraints."""
    same_lang_result = await db.execute(
        select(Summary).where(
            Summary.article_id == article_id,
            Summary.angle == summary_angle,
            Summary.language == language,
        )
    )
    existing_same_lang = same_lang_result.scalar_one_or_none()
    if existing_same_lang:
        existing_same_lang.text = text
        existing_same_lang.model = settings.OPENAI_MODEL
        existing_same_lang.prompt_template = settings.SUMMARY_CACHE_VERSION
        existing_same_lang.source_offsets = source_offsets
        existing_same_lang.confidence = confidence
        await db.flush()
        return existing_same_lang

    candidate = Summary(
        article_id=article_id,
        angle=summary_angle,
        language=language,
        text=text,
        model=settings.OPENAI_MODEL,
        prompt_template=settings.SUMMARY_CACHE_VERSION,
        source_offsets=source_offsets,
        confidence=confidence,
    )
    try:
        async with db.begin_nested():
            db.add(candidate)
            await db.flush()
        return candidate
    except IntegrityError:
        # Legacy production databases may still enforce uniqueness on (article_id, angle)
        # instead of (article_id, angle, language). Fall back to update-in-place.
        legacy_result = await db.execute(
            select(Summary).where(
                Summary.article_id == article_id,
                Summary.angle == summary_angle,
            )
        )
        legacy_row = legacy_result.scalar_one_or_none()
        if legacy_row is None:
            raise
        legacy_row.language = language
        legacy_row.text = text
        legacy_row.model = settings.OPENAI_MODEL
        legacy_row.prompt_template = settings.SUMMARY_CACHE_VERSION
        legacy_row.source_offsets = source_offsets
        legacy_row.confidence = confidence
        await db.flush()
        return legacy_row


def _date_sort_key():
    """Sort by published_at when available, otherwise fallback to ingested_at."""
    return func.coalesce(Article.published_at, Article.ingested_at)


def _article_to_response(
    article: Article,
    source_name: str = None,
    extractive: str = None,
    angles: list[str] = None,
    is_bookmarked: bool = False,
    relevance_score: float = None,
    recommendation_reasons: list[str] = None,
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
        is_bookmarked=is_bookmarked,
        topics=article.topics,
        relevance_score=relevance_score,
        recommendation_reasons=recommendation_reasons or [],
    )


def _build_recommendation_reasons(
    article: Article,
    user_pref: UserPreference | None,
    effective_trust_min: float,
    use_relevance: bool,
) -> list[str]:
    reasons: list[str] = []

    if not user_pref or not user_pref.personalization_enabled:
        return ["Fresh unseen story"]

    preferred_topics = set(user_pref.preferred_topics or [])
    raw_priority_map = getattr(user_pref, "topic_priorities", {}) or {}
    priority_map = raw_priority_map if isinstance(raw_priority_map, dict) else {}
    topic_matches = [t for t in (article.topics or []) if t in preferred_topics]
    if topic_matches:
        top_topic = topic_matches[0]
        if int(priority_map.get(top_topic, 2)) >= 3:
            reasons.append(f"High-priority interest: {top_topic}")
        else:
            reasons.append(f"{', '.join(topic_matches[:2])}")

    preferred_sources = set(user_pref.preferred_source_ids or [])
    if article.source_id in preferred_sources:
        reasons.append("From a source you prefer")

    trust_score = article.trust_score or 0.0
    if trust_score >= max(0.75, effective_trust_min):
        reasons.append("High trust source")

    if use_relevance and article.embedding is not None:
        reasons.append("Similar to stories you engaged with")

    if not reasons:
        reasons.append("Based on your current feed settings")

    return reasons[:2]


async def _get_visible_source_filter(user: User, db: AsyncSession):
    """Build source visibility filter: common + owned + subscribed sources."""
    sub_result = await db.execute(
        select(UserSourceSubscription.source_id).where(
            UserSourceSubscription.user_id == user.id
        )
    )
    subscribed_ids = [row[0] for row in sub_result.all()]

    conditions = [
        Source.user_id == None,  # common (global) sources
        Source.user_id == user.id,  # user-owned sources
    ]
    if subscribed_ids:
        conditions.append(Source.id.in_(subscribed_ids))  # subscribed sources
    return or_(*conditions)


@router.get("/unseen-count")
async def get_unseen_count(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Lightweight endpoint: returns just the count of unseen articles for polling."""
    seen_ids = await seen_service.get_seen_article_ids(current_user.id, db)
    source_filter = await _get_visible_source_filter(current_user, db)

    # Load user preferences for personalization filters
    pref_result = await db.execute(
        select(UserPreference).where(UserPreference.user_id == current_user.id)
    )
    user_pref = pref_result.scalar_one_or_none()

    query = (
        select(func.count())
        .select_from(Article)
        .join(Source, Article.source_id == Source.id)
        .where(
            Article.is_deleted == False,
            or_(
                Article.status.is_(None),
                Article.status != ArticleStatus.REMOVED,
            ),
            source_filter,
        )
    )

    # Newcomers (onboarding not yet completed) see only the last 7 days
    if not current_user.onboarding_completed:
        newcomer_cutoff = datetime.now(timezone.utc) - timedelta(days=7)
        query = query.where(Article.ingested_at >= newcomer_cutoff)

    # Apply same personalization filters as get_unseen_articles
    if user_pref:
        if user_pref.min_trust_score and user_pref.min_trust_score > 0:
            query = query.where(Article.trust_score >= user_pref.min_trust_score)
        if user_pref.blocked_source_ids:
            query = query.where(Article.source_id.notin_(user_pref.blocked_source_ids))
        if user_pref.blocked_topics:
            for topic in user_pref.blocked_topics:
                query = query.where(
                    or_(
                        Article.topics == None,
                        ~Article.topics.op("@>")(cast(literal(f'["{topic}"]'), JSONB)),
                    )
                )
        if user_pref.preferred_topics and user_pref.personalization_enabled:
            topic_conditions = [
                Article.topics.op("@>")(cast(literal(f'["{t}"]'), JSONB))
                for t in user_pref.preferred_topics
            ]
            query = query.where(or_(Article.topics == None, *topic_conditions))

    if seen_ids:
        query = query.where(Article.id.notin_(seen_ids))
    count = (await db.execute(query)).scalar() or 0
    return {"unseen_count": count}


@router.get("/unseen", response_model=UnseenResponse)
async def get_unseen_articles(
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    trust_min: float = Query(0.0, ge=0.0, le=1.0),
    sort_by: str = Query("relevance", pattern="^(date|trust|reading_time|relevance)$"),
    sort_order: str = Query("desc", pattern="^(asc|desc)$"),
    source_id: str = Query(None),
    topic: Optional[str] = Query(
        None,
        max_length=100,
        pattern=r"^[a-zA-Z0-9 \-_&/+#.]+$",
        description="Topic filter — alphanumeric characters, spaces, and common punctuation only",
    ),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get articles the current user hasn't seen yet.

    sort_by=relevance uses personalized ranking based on user interest profile.
    """
    # Get seen article IDs
    seen_ids = await seen_service.get_seen_article_ids(current_user.id, db)

    # Get bookmarked article IDs
    bookmark_result = await db.execute(
        select(Bookmark.article_id).where(Bookmark.user_id == current_user.id)
    )
    bookmarked_ids = {row[0] for row in bookmark_result.all()}

    # Load user preferences for personalization
    pref_result = await db.execute(
        select(UserPreference).where(UserPreference.user_id == current_user.id)
    )
    user_pref = pref_result.scalar_one_or_none()

    # Use preference trust minimum if higher than query param
    effective_trust_min = trust_min
    if (
        user_pref
        and user_pref.min_trust_score
        and user_pref.min_trust_score > trust_min
    ):
        effective_trust_min = user_pref.min_trust_score

    # Query unseen articles (global + user-owned + subscribed sources)
    source_filter = await _get_visible_source_filter(current_user, db)
    query = (
        select(Article, Source.name)
        .join(Source, Article.source_id == Source.id)
        .where(
            Article.is_deleted == False,
            or_(
                Article.status.is_(None),
                Article.status != ArticleStatus.REMOVED,
            ),
            source_filter,
        )
    )

    # Newcomers (onboarding not yet completed) see only the last 7 days
    if not current_user.onboarding_completed:
        newcomer_cutoff = datetime.now(timezone.utc) - timedelta(days=7)
        query = query.where(Article.ingested_at >= newcomer_cutoff)

    if effective_trust_min > 0:
        query = query.where(Article.trust_score >= effective_trust_min)

    if source_id:
        query = query.where(Article.source_id == UUID(source_id))

    if topic:
        query = query.where(
            Article.topics.op("@>")(cast(literal(f'["{topic}"]'), JSONB))
        )

    # Apply personalization filters from preferences
    if user_pref:
        if user_pref.blocked_source_ids:
            query = query.where(Article.source_id.notin_(user_pref.blocked_source_ids))
        # Filter by blocked topics
        if user_pref.blocked_topics:
            for btopic in user_pref.blocked_topics:
                query = query.where(
                    or_(
                        Article.topics == None,
                        ~Article.topics.op("@>")(cast(literal(f'["{btopic}"]'), JSONB)),
                    )
                )
        # Filter by preferred topics (only show matching articles when user has preferences)
        if user_pref.preferred_topics and user_pref.personalization_enabled:
            topic_conditions = [
                Article.topics.op("@>")(cast(literal(f'["{t}"]'), JSONB))
                for t in user_pref.preferred_topics
            ]
            query = query.where(or_(Article.topics == None, *topic_conditions))

    if seen_ids:
        query = query.where(Article.id.notin_(seen_ids))

    # Count total unseen
    count_query = select(func.count()).select_from(query.subquery())
    total_result = await db.execute(count_query)
    total_unseen = total_result.scalar() or 0

    # Relevance scoring: use pgvector cosine distance when user has interest embedding
    use_relevance = (
        sort_by == "relevance"
        and user_pref
        and user_pref.personalization_enabled
        and user_pref.interest_embedding is not None
    )

    if use_relevance:
        # pgvector cosine distance: <=> returns distance (0 = identical, 2 = opposite)
        # Convert to similarity: 1 - distance/2
        distance = Article.embedding.cosine_distance(user_pref.interest_embedding)
        query = query.where(Article.embedding.isnot(None))
        query = query.order_by(
            distance.asc(),  # lowest distance = most relevant
            desc(_date_sort_key()),
            desc(Article.id),
        )
    elif (
        sort_by == "relevance"
        and user_pref
        and user_pref.personalization_enabled
        and (user_pref.preferred_topics or [])
    ):
        weighted_topic_score = None
        raw_priority_map = getattr(user_pref, "topic_priorities", {}) or {}
        priority_map = raw_priority_map if isinstance(raw_priority_map, dict) else {}
        for pref_topic in user_pref.preferred_topics or []:
            topic_weight = max(1, min(3, int(priority_map.get(pref_topic, 2))))
            topic_match = Article.topics.op("@>")(
                cast(literal(f'["{pref_topic}"]'), JSONB)
            )
            term = case((topic_match, topic_weight), else_=0)
            weighted_topic_score = (
                term if weighted_topic_score is None else (weighted_topic_score + term)
            )

        if weighted_topic_score is not None:
            query = query.order_by(
                weighted_topic_score.desc(),
                desc(Article.trust_score),
                desc(_date_sort_key()),
                desc(Article.id),
            )
        else:
            query = query.order_by(
                desc(Article.trust_score),
                desc(_date_sort_key()),
                desc(Article.id),
            )
    else:
        # Standard sorting
        if sort_by == "trust":
            order_col = Article.trust_score
        elif sort_by == "reading_time":
            order_col = _date_sort_key()
        else:
            order_col = _date_sort_key()

        if sort_order == "asc":
            query = query.order_by(asc(order_col), asc(Article.id))
        else:
            query = query.order_by(desc(order_col), desc(Article.id))

    query = query.offset(offset).limit(limit)
    result = await db.execute(query)
    rows = result.all()

    # Build responses with extractive summaries (batch query to avoid N+1)
    article_ids = [article.id for article, _ in rows]

    # Batch fetch all summaries for these articles in one query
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

        # Fallback: use metadata extractive_summary
        if not extractive and article.metadata_:
            extractive = article.metadata_.get("extractive_summary")

        articles.append(
            _article_to_response(
                article,
                source_name,
                extractive,
                angles,
                is_bookmarked=article.id in bookmarked_ids,
                recommendation_reasons=_build_recommendation_reasons(
                    article=article,
                    user_pref=user_pref,
                    effective_trust_min=effective_trust_min,
                    use_relevance=use_relevance,
                ),
            )
        )

    ranking_meta = None
    if sort_by == "relevance":
        ranking_meta = {
            "weights": _RANKING_BLEND_WEIGHTS,
            "mode": "embedding" if use_relevance else "topic_priority",
        }

    return UnseenResponse(
        articles=articles,
        total_unseen=total_unseen,
        has_more=(offset + limit) < total_unseen,
        next_offset=offset + len(articles),
        ranking_meta=ranking_meta,
    )


@router.get("/unseen-topic-counts")
async def get_unseen_topic_counts(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return per-topic article counts scoped to what the user has not yet seen.

    Applies the same source visibility, personalization, and seen-exclusion
    filters as the /unseen endpoint so the counts match what the feed shows.
    """
    from app.api.public import ALL_TOPICS

    seen_ids = await seen_service.get_seen_article_ids(current_user.id, db)

    pref_result = await db.execute(
        select(UserPreference).where(UserPreference.user_id == current_user.id)
    )
    user_pref = pref_result.scalar_one_or_none()

    source_filter = await _get_visible_source_filter(current_user, db)

    base_query = (
        select(Article)
        .join(Source, Article.source_id == Source.id)
        .where(
            Article.is_deleted == False,
            or_(
                Article.status.is_(None),
                Article.status != ArticleStatus.REMOVED,
            ),
            source_filter,
        )
    )

    # Newcomers (onboarding not yet completed) see only the last 7 days
    if not current_user.onboarding_completed:
        newcomer_cutoff = datetime.now(timezone.utc) - timedelta(days=7)
        base_query = base_query.where(Article.ingested_at >= newcomer_cutoff)

    if seen_ids:
        base_query = base_query.where(Article.id.notin_(seen_ids))

    if user_pref:
        if user_pref.blocked_source_ids:
            base_query = base_query.where(
                Article.source_id.notin_(user_pref.blocked_source_ids)
            )
        if user_pref.blocked_topics:
            for t in user_pref.blocked_topics:
                base_query = base_query.where(
                    or_(
                        Article.topics == None,
                        ~Article.topics.op("@>")(cast(literal(f'["{t}"]'), JSONB)),
                    )
                )

    # Single query: fetch all topic lists from qualifying unseen articles, then
    # count in Python.  Replaces the previous N+1 loop (one DB round-trip per topic).
    topics_only_query = base_query.with_only_columns(Article.topics)
    topics_rows = await db.execute(topics_only_query)
    all_topic_lists = topics_rows.scalars().all()

    all_topics_set = set(ALL_TOPICS)
    topic_counts: dict[str, int] = {}
    for topic_list in all_topic_lists:
        if not topic_list:
            continue
        for t in topic_list:
            if t in all_topics_set:
                topic_counts[t] = topic_counts.get(t, 0) + 1

    sorted_topics = sorted(topic_counts.items(), key=lambda x: x[1], reverse=True)
    return {
        "topics": [
            {"name": name, "article_count": count} for name, count in sorted_topics
        ],
        "all_topics": ALL_TOPICS,
    }


@router.get("/digest-preview", response_model=DigestPreviewResponse)
async def get_digest_preview(
    interest: Optional[str] = Query(None, max_length=100),
    purpose: str = Query(
        "daily_work",
        pattern="^(daily_work|investing|research|learning|startup_ideas)$",
    ),
    limit: int = Query(5, ge=1, le=5),
    request: Request = None,
    current_user: Optional[User] = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    """Return a short curated digest preview for activation flows.

    Works for both authenticated and guest sessions. Guests are rate-limited
    using the same lightweight guard used by summary generation.
    """
    if current_user is None:
        await check_guest_limit("summary", request)

    normalized_interest = (interest or "").strip()
    use_interest_filter = len(normalized_interest) > 0

    base_query = (
        select(Article, Source.name)
        .join(Source, Article.source_id == Source.id)
        .where(
            Article.is_deleted == False,
            or_(
                Article.status.is_(None),
                Article.status != ArticleStatus.REMOVED,
            ),
            Source.user_id == None,
            Source.is_active == True,
        )
    )

    def _with_interest_filter(query):
        if not use_interest_filter:
            return query
        return query.where(
            Article.topics.op("@>")(cast(literal(f'["{normalized_interest}"]'), JSONB))
        )

    def _ordered(query):
        return query.order_by(
            desc(Article.trust_score),
            desc(_date_sort_key()),
            desc(Article.id),
        ).limit(limit)

    result = await db.execute(_ordered(_with_interest_filter(base_query)))
    rows = result.all()

    if use_interest_filter and not rows:
        fallback_result = await db.execute(_ordered(base_query))
        rows = fallback_result.all()

    article_ids = [article.id for article, _ in rows]
    summary_by_article: dict[UUID, str] = {}
    if article_ids:
        summary_result = await db.execute(
            select(Summary.article_id, Summary.text)
            .where(
                Summary.article_id.in_(article_ids),
                Summary.angle == SummaryAngle.SUMMARY,
            )
            .order_by(desc(Summary.created_at))
        )
        for art_id, text in summary_result.all():
            if art_id not in summary_by_article and text:
                summary_by_article[art_id] = text

    cards: list[DigestPreviewCard] = []
    for article, source_name in rows:
        summary_text = summary_by_article.get(article.id)
        if not summary_text and article.metadata_:
            summary_text = article.metadata_.get("extractive_summary")
        if not summary_text:
            summary_text = "No summary available yet."
        cards.append(
            DigestPreviewCard(
                id=str(article.id),
                title=article.title or "Untitled",
                source_name=source_name,
                summary=summary_text,
                trust_score=article.trust_score,
                url=article.url,
                published_at=article.published_at,
                topics=article.topics or [],
            )
        )

    return DigestPreviewResponse(
        cards=cards,
        interest=normalized_interest or None,
        purpose=purpose,
    )


@router.get("/{article_id}")
async def get_article(
    article_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get full article detail."""
    source_filter = await _get_visible_source_filter(current_user, db)
    result = await db.execute(
        select(Article, Source.name)
        .join(Source, Article.source_id == Source.id)
        .where(
            Article.id == article_id,
            Article.is_deleted == False,
            source_filter,
        )
    )
    row = result.one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Article not found")

    article, source_name = row

    # Check bookmark status
    bm_result = await db.execute(
        select(Bookmark.id).where(
            Bookmark.user_id == current_user.id,
            Bookmark.article_id == article.id,
        )
    )
    is_bookmarked = bm_result.scalar_one_or_none() is not None

    # Get all summaries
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

    # Fallback: use metadata extractive_summary
    if not extractive and article.metadata_:
        extractive = article.metadata_.get("extractive_summary")

    return {
        **_article_to_response(
            article, source_name, extractive, angles, is_bookmarked
        ).model_dump(),
        "plaintext": article.plaintext,
        "canonical_url": article.canonical_url,
    }


@router.post("/{article_id}/mark-seen")
async def mark_seen(
    article_id: UUID,
    body: MarkSeenRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Mark an article as seen."""
    result = await db.execute(select(Article).where(Article.id == article_id))
    article = result.scalar_one_or_none()
    if not article:
        raise HTTPException(status_code=404, detail="Article not found")

    await seen_service.mark_seen(
        user_id=current_user.id,
        article_id=article.id,
        url=article.url,
        db=db,
        device=body.device,
        method=body.method,
    )

    # Update reading streak
    await _update_reading_streak(current_user.id, db)

    return {"status": "ok"}


@router.get("/{article_id}/summary")
async def get_article_summary(
    article_id: UUID,
    angle: str = Query("summary"),
    language: str = Query("en"),
    request: Request = None,
    current_user: Optional[User] = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    """Get a specific angle summary for an article. Generates on-demand if not cached."""
    try:
        summary_angle = SummaryAngle(angle)
    except ValueError:
        raise HTTPException(status_code=400, detail=f"Invalid angle: {angle}")

    # Check if summary already exists (cached) for this language
    result = await db.execute(
        select(Summary).where(
            Summary.article_id == article_id,
            Summary.angle == summary_angle,
            Summary.language == language,
        )
    )
    summary = result.scalar_one_or_none()

    if summary and _is_summary_cache_current(summary):
        from app.schemas.summary import SummaryResponse

        return SummaryResponse(
            id=str(summary.id),
            article_id=str(summary.article_id),
            angle=summary.angle.value,
            text=summary.text,
            model=summary.model,
            confidence=summary.confidence,
            source_offsets=summary.source_offsets,
            created_at=summary.created_at,
        )

    if summary:
        await db.delete(summary)
        await db.flush()

    # On-demand generation: check AI usage limits
    from app.services import usage_service, ai_service

    if current_user is None:
        await check_guest_limit("summary", request)
    else:
        await usage_service.check_usage(current_user, db)

    # Fetch article for plaintext
    art_result = await db.execute(
        select(Article).where(Article.id == article_id, Article.is_deleted == False)
    )
    article = art_result.scalar_one_or_none()
    if not article or not article.plaintext:
        raise HTTPException(
            status_code=400, detail="Article text not available for summary"
        )

    try:
        result_data = await ai_service.multi_angle_summary(
            article.plaintext, summary_angle, language=language
        )
    except RateLimitError:
        raise HTTPException(
            status_code=503, detail="AI service quota exceeded — please try again later"
        )
    if not result_data:
        raise HTTPException(status_code=503, detail="AI service unavailable")

    # Increment usage only after successful AI call
    if current_user is not None:
        await usage_service.increment_usage(current_user, db)

    summary_text, paragraphs_used = result_data
    new_summary = await _persist_summary(
        db,
        article_id=article.id,
        summary_angle=summary_angle,
        language=language,
        text=summary_text,
        source_offsets=paragraphs_used,
        confidence=0.85,
    )

    from app.schemas.summary import SummaryResponse

    return SummaryResponse(
        id=str(new_summary.id),
        article_id=str(new_summary.article_id),
        angle=new_summary.angle.value,
        text=new_summary.text,
        model=new_summary.model,
        confidence=new_summary.confidence,
        source_offsets=new_summary.source_offsets,
        created_at=new_summary.created_at,
    )


@router.get("/{article_id}/anchors")
async def get_article_anchors(
    article_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get anchor mappings for an article's summaries."""
    from app.services import anchor_service
    from app.schemas.summary import AnchorResponse

    anchors = await anchor_service.get_anchors_for_article(article_id, db)
    return [
        AnchorResponse(
            id=str(a.id),
            summary_id=str(a.summary_id),
            sentence_index=a.sentence_index,
            source_offsets=a.source_offsets,
            snippet=a.snippet,
            confidence=a.confidence,
        )
        for a in anchors
    ]


@router.post("/{article_id}/bookmark")
async def toggle_bookmark(
    article_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Toggle bookmark on an article. Returns new bookmark state."""
    result = await db.execute(
        select(Bookmark).where(
            Bookmark.user_id == current_user.id,
            Bookmark.article_id == article_id,
        )
    )
    existing = result.scalar_one_or_none()
    if existing:
        await db.delete(existing)
        return {"bookmarked": False}
    else:
        bookmark = Bookmark(user_id=current_user.id, article_id=article_id)
        db.add(bookmark)

        # Bookmarking is a strong interest signal — update interest profile
        article_result = await db.execute(
            select(Article).where(Article.id == article_id)
        )
        article = article_result.scalar_one_or_none()
        if article:
            from app.services import personalization_service

            await personalization_service.update_interest_embedding(
                current_user.id, article, db
            )

        return {"bookmarked": True}


@router.get("/bookmarks/list")
async def get_bookmarks(
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get paginated bookmarked articles."""
    # Count total bookmarks for this user
    count_query = (
        select(func.count())
        .where(Bookmark.user_id == current_user.id)
        .select_from(Bookmark)
    )
    total = (await db.execute(count_query)).scalar() or 0

    result = await db.execute(
        select(Article, Source.name, Bookmark.created_at)
        .join(Source, Article.source_id == Source.id)
        .join(Bookmark, Bookmark.article_id == Article.id)
        .where(
            Bookmark.user_id == current_user.id,
            Article.is_deleted == False,
        )
        .order_by(desc(Bookmark.created_at))
        .offset(offset)
        .limit(limit)
    )
    rows = result.all()

    articles = []
    for article, source_name, _ in rows:
        extractive = None
        if article.metadata_:
            extractive = article.metadata_.get("extractive_summary")
        articles.append(
            _article_to_response(
                article, source_name, extractive, [], is_bookmarked=True
            )
        )
    return {
        "articles": articles,
        "total": total,
        "has_more": (offset + limit) < total,
        "next_offset": offset + len(articles),
    }


@router.post("/bulk-seen")
async def bulk_mark_seen(
    article_ids: list[str],
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Mark multiple articles as seen at once."""
    for aid in article_ids:
        result = await db.execute(select(Article).where(Article.id == UUID(aid)))
        article = result.scalar_one_or_none()
        if article:
            await seen_service.mark_seen(
                user_id=current_user.id,
                article_id=article.id,
                url=article.url,
                db=db,
                device="web",
                method="bulk",
            )
    return {"status": "ok", "count": len(article_ids)}


@router.get("/search/query")
async def search_articles(
    q: str = Query(..., min_length=1, max_length=200),
    limit: int = Query(20, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Search articles by title or content."""
    search_term = f"%{q}%"
    source_filter = await _get_visible_source_filter(current_user, db)
    result = await db.execute(
        select(Article, Source.name)
        .join(Source, Article.source_id == Source.id)
        .where(
            Article.is_deleted == False,
            source_filter,
            or_(
                Article.title.ilike(search_term),
                Article.plaintext.ilike(search_term),
            ),
        )
        .order_by(desc(Article.ingested_at))
        .limit(limit)
    )
    rows = result.all()

    articles = []
    for article, source_name in rows:
        extractive = None
        if article.metadata_:
            extractive = article.metadata_.get("extractive_summary")
        articles.append(_article_to_response(article, source_name, extractive))
    return {"query": q, "results": articles, "total": len(articles)}


@router.post("/{article_id}/ask")
async def ask_about_article(
    article_id: UUID,
    body: dict,
    request: Request = None,
    current_user: Optional[User] = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    """Ask a question about an article. Uses the article content as context."""
    question = body.get("question", "").strip()
    if not question or len(question) > 500:
        raise HTTPException(
            status_code=400, detail="Question is required (max 500 chars)"
        )

    result = await db.execute(
        select(Article).where(Article.id == article_id, Article.is_deleted == False)
    )
    article = result.scalar_one_or_none()
    if not article:
        raise HTTPException(status_code=404, detail="Article not found")

    if not article.plaintext:
        raise HTTPException(
            status_code=400, detail="Article text not available for Q&A"
        )

    # Check Q&A usage limits (separate from summary usage)
    from app.services import usage_service

    if current_user is None:
        await check_guest_limit("qa", request)
    else:
        await usage_service.check_qa_usage(current_user, db)

    from app.services import ai_service

    try:
        language = body.get("language", "en")
        answer = await ai_service.answer_question(
            article.plaintext, question, language=language
        )
    except RateLimitError:
        raise HTTPException(
            status_code=503, detail="AI service quota exceeded — please try again later"
        )
    if not answer:
        raise HTTPException(status_code=503, detail="AI service unavailable")

    # Increment Q&A usage only after successful AI call
    if current_user is not None:
        await usage_service.increment_qa_usage(current_user, db)

        # Q&A is a strong engagement signal — update interest profile
        from app.services import personalization_service

        await personalization_service.update_interest_embedding(
            current_user.id, article, db
        )

    return {"question": question, "answer": answer}


@router.post("/{article_id}/ask-stream")
async def ask_about_article_stream(
    article_id: UUID,
    body: dict,
    request: Request = None,
    current_user: Optional[User] = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    """Stream a Q&A answer about an article via SSE."""
    question = body.get("question", "").strip()
    language = body.get("language", "en")
    if not question or len(question) > 500:
        raise HTTPException(
            status_code=400, detail="Question is required (max 500 chars)"
        )

    result = await db.execute(
        select(Article).where(Article.id == article_id, Article.is_deleted == False)
    )
    article = result.scalar_one_or_none()
    if not article:
        raise HTTPException(status_code=404, detail="Article not found")
    if not article.plaintext:
        raise HTTPException(
            status_code=400, detail="Article text not available for Q&A"
        )

    from app.services import usage_service

    if current_user is None:
        await check_guest_limit("qa", request)
    else:
        await usage_service.check_qa_usage(current_user, db)
    await db.commit()

    from app.services import ai_service
    import json as _json

    async def _event_stream():
        full_answer = []
        try:
            async for chunk in ai_service.answer_question_stream(
                article.plaintext, question, language=language
            ):
                full_answer.append(chunk)
                yield f"data: {_json.dumps({'chunk': chunk})}\n\n"
            # Increment Q&A usage only after successful streaming (auth users only)
            if current_user is not None:
                from app.database import AsyncSessionLocal

                async with AsyncSessionLocal() as inc_db:
                    from sqlalchemy import select as _sel
                    from app.models.user import User as _U

                    u = (
                        await inc_db.execute(_sel(_U).where(_U.id == current_user.id))
                    ).scalar_one()
                    usage_info = await usage_service.increment_qa_usage(u, inc_db)
                    await inc_db.commit()
                yield f"data: {_json.dumps({'done': True, 'usage': usage_info})}\n\n"
            else:
                yield f"data: {_json.dumps({'done': True})}\n\n"
        except RateLimitError:
            yield f"data: {_json.dumps({'error': 'AI service quota exceeded — please try again later'})}\n\n"
        except Exception:
            yield f"data: {_json.dumps({'error': 'AI service unavailable'})}\n\n"

    return StreamingResponse(_event_stream(), media_type="text/event-stream")


@router.get("/{article_id}/summary-stream")
async def get_article_summary_stream(
    article_id: UUID,
    angle: str = Query("summary"),
    language: str = Query("en"),
    force: bool = Query(False, description="Bypass cache and regenerate summary"),
    request: Request = None,
    current_user: Optional[User] = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    """Stream an AI summary for an article via SSE."""
    try:
        summary_angle = SummaryAngle(angle)
    except ValueError:
        raise HTTPException(status_code=400, detail=f"Invalid angle: {angle}")

    # If force=True, delete the existing cached entry so we regenerate fresh
    if force:
        existing = await db.execute(
            select(Summary).where(
                Summary.article_id == article_id,
                Summary.angle == summary_angle,
                Summary.language == language,
            )
        )
        stale = existing.scalar_one_or_none()
        if stale:
            await db.delete(stale)
            await db.commit()

    # Check cache first (language-aware)
    result = await db.execute(
        select(Summary).where(
            Summary.article_id == article_id,
            Summary.angle == summary_angle,
            Summary.language == language,
        )
    )
    cached = result.scalar_one_or_none()
    if cached and _is_summary_cache_current(cached):
        import json as _json

        async def _cached_stream():
            yield f"data: {_json.dumps({'chunk': cached.text})}\n\n"
            yield f"data: {_json.dumps({'done': True, 'cached': True})}\n\n"

        return StreamingResponse(_cached_stream(), media_type="text/event-stream")

    if cached:
        await db.delete(cached)
        await db.flush()

    from app.services import usage_service

    if current_user is None:
        await check_guest_limit("summary", request)
    else:
        await usage_service.check_usage(current_user, db)

    art_result = await db.execute(
        select(Article).where(Article.id == article_id, Article.is_deleted == False)
    )
    article = art_result.scalar_one_or_none()
    if not article or not article.plaintext:
        raise HTTPException(
            status_code=400, detail="Article text not available for summary"
        )

    await db.commit()

    from app.services import ai_service
    import json as _json

    async def _event_stream():
        full_text = []
        try:
            async for chunk in ai_service.multi_angle_summary_stream(
                article.plaintext, summary_angle, language=language
            ):
                full_text.append(chunk)
                yield f"data: {_json.dumps({'chunk': chunk})}\n\n"

            # Save to cache + increment usage after success
            from app.database import AsyncSessionLocal

            usage_info = None
            persist_error = None
            try:
                async with AsyncSessionLocal() as save_db:
                    await _persist_summary(
                        save_db,
                        article_id=article.id,
                        summary_angle=summary_angle,
                        language=language,
                        text="".join(full_text),
                        source_offsets=[],
                        confidence=0.85,
                    )
                    if current_user is not None:
                        from sqlalchemy import select as _sel
                        from app.models.user import User as _U

                        u = (
                            await save_db.execute(
                                _sel(_U).where(_U.id == current_user.id)
                            )
                        ).scalar_one()
                        usage_info = await usage_service.increment_usage(u, save_db)
                    await save_db.commit()
            except Exception as exc:
                # Do not fail the SSE after content has already streamed to the client.
                # Preserve UX and surface server-side diagnostics for follow-up.
                persist_error = str(exc)
                logger.exception(
                    "Summary post-processing failed for article=%s angle=%s lang=%s",
                    article_id,
                    summary_angle.value,
                    language,
                )

            done_payload = {"done": True}
            if usage_info is not None:
                done_payload["usage"] = usage_info
            if persist_error:
                done_payload["persist_warning"] = persist_error
            yield f"data: {_json.dumps(done_payload)}\n\n"
        except RateLimitError:
            yield f"data: {_json.dumps({'error': 'AI service quota exceeded — please try again later'})}\n\n"
        except Exception:
            yield f"data: {_json.dumps({'error': 'AI service unavailable'})}\n\n"

    return StreamingResponse(_event_stream(), media_type="text/event-stream")


# ── Reading Streak & Stats ──────────────────────────────────────────────


async def _update_reading_streak(user_id: UUID, db: AsyncSession):
    """Update user's reading streak after marking an article as seen."""
    from datetime import date as _date

    today = _date.today()
    result = await db.execute(
        select(ReadingStreak).where(ReadingStreak.user_id == user_id)
    )
    streak = result.scalar_one_or_none()

    if not streak:
        streak = ReadingStreak(
            user_id=user_id,
            current_streak=1,
            longest_streak=1,
            last_read_date=today,
            total_articles_read=1,
            total_reading_days=1,
        )
        db.add(streak)
        from app.services import notification_service

        await notification_service.create_streak_notification(user_id, streak, db)
        return

    streak.total_articles_read = (streak.total_articles_read or 0) + 1

    if streak.last_read_date == today:
        return  # Already counted today

    if streak.last_read_date and (today - streak.last_read_date).days == 1:
        # Consecutive day
        streak.current_streak = (streak.current_streak or 0) + 1
    elif streak.last_read_date and (today - streak.last_read_date).days > 1:
        # Streak broken
        streak.current_streak = 1
    else:
        streak.current_streak = 1

    streak.last_read_date = today
    streak.total_reading_days = (streak.total_reading_days or 0) + 1
    if (streak.current_streak or 0) > (streak.longest_streak or 0):
        streak.longest_streak = streak.current_streak

    from app.services import notification_service

    await notification_service.create_streak_notification(user_id, streak, db)


@router.get("/stats/reading")
async def get_reading_stats(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get reading stats and streak for the current user."""
    from app.models.seen import UserArticleSeen

    # Streak
    streak_result = await db.execute(
        select(ReadingStreak).where(ReadingStreak.user_id == current_user.id)
    )
    streak = streak_result.scalar_one_or_none()

    # Reading activity (articles read per day, last 30 days)
    from datetime import datetime as _dt, timedelta, timezone as _tz

    cutoff = _dt.now(_tz.utc) - timedelta(days=30)
    daily_result = await db.execute(
        select(
            func.date_trunc("day", UserArticleSeen.seen_at).label("day"),
            func.count().label("count"),
        )
        .where(
            UserArticleSeen.user_id == current_user.id,
            UserArticleSeen.seen_at >= cutoff,
        )
        .group_by("day")
        .order_by("day")
    )
    daily_activity = [
        {"date": row.day.isoformat() if row.day else None, "count": row.count}
        for row in daily_result.all()
    ]

    # Total seen count
    total_seen = (
        await db.execute(
            select(func.count())
            .select_from(UserArticleSeen)
            .where(UserArticleSeen.user_id == current_user.id)
        )
    ).scalar() or 0

    # Top sources read
    top_sources_result = await db.execute(
        select(Source.name, func.count().label("cnt"))
        .join(Article, Article.source_id == Source.id)
        .join(UserArticleSeen, UserArticleSeen.article_id == Article.id)
        .where(UserArticleSeen.user_id == current_user.id)
        .group_by(Source.name)
        .order_by(desc("cnt"))
        .limit(5)
    )
    top_sources = [
        {"source": row.name or "Unknown", "count": row.cnt}
        for row in top_sources_result.all()
    ]

    return {
        "streak": {
            "current": streak.current_streak if streak else 0,
            "longest": streak.longest_streak if streak else 0,
            "last_read_date": streak.last_read_date.isoformat()
            if streak and streak.last_read_date
            else None,
            "total_articles_read": streak.total_articles_read if streak else 0,
            "total_reading_days": streak.total_reading_days if streak else 0,
        },
        "total_articles_read": total_seen,
        "daily_activity": daily_activity,
        "top_sources": top_sources,
    }


@router.get("/{article_id}/related")
async def get_related_articles(
    article_id: UUID,
    limit: int = Query(5, ge=1, le=20),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get related/similar articles for a given article, based on topic overlap
    and embedding similarity. Excludes articles the user has already seen."""
    from app.models.seen import UserArticleSeen

    result = await db.execute(
        select(Article).where(Article.id == article_id, Article.is_deleted == False)
    )
    article = result.scalar_one_or_none()
    if not article:
        raise HTTPException(status_code=404, detail="Article not found")

    # Build source visibility filter so related articles are accessible to this user
    source_filter = await _get_visible_source_filter(current_user, db)

    # Get seen article IDs for the user
    seen_result = await db.execute(
        select(UserArticleSeen.article_id).where(
            UserArticleSeen.user_id == current_user.id
        )
    )
    seen_ids = {row[0] for row in seen_result.all()}
    # Always exclude current article
    seen_ids.add(article.id)

    candidates = []

    # Strategy 1: Embedding similarity (if article has embedding)
    if article.embedding is not None:
        embedding_query = (
            select(
                Article,
                Source.name.label("source_name"),
                Article.embedding.cosine_distance(article.embedding).label("distance"),
            )
            .join(Source, Article.source_id == Source.id)
            .where(
                Article.is_deleted == False,
                Article.status == ArticleStatus.READY,
                Article.id.notin_(seen_ids),
                Article.embedding.isnot(None),
                source_filter,
            )
            .order_by("distance")
            .limit(limit)
        )
        emb_result = await db.execute(embedding_query)
        for row in emb_result.all():
            art = row[0]
            source_name = row[1]
            distance = row[2]
            similarity = max(0, 1 - distance / 2)
            extractive = (
                art.metadata_.get("extractive_summary") if art.metadata_ else None
            )
            candidates.append(
                {
                    **_article_to_response(art, source_name, extractive).__dict__,
                    "similarity": round(similarity, 3),
                }
            )

    # Strategy 2: Topic overlap fallback (if not enough from embeddings)
    if len(candidates) < limit and article.topics:
        topic_conditions = []
        for t in article.topics:
            topic_conditions.append(
                Article.topics.op("@>")(cast(literal(f'["{t}"]'), JSONB))
            )
        if topic_conditions:
            topic_query = (
                select(Article, Source.name.label("source_name"))
                .join(Source, Article.source_id == Source.id)
                .where(
                    Article.is_deleted == False,
                    Article.status == ArticleStatus.READY,
                    Article.id.notin_(seen_ids),
                    source_filter,
                    or_(*topic_conditions),
                )
                .order_by(desc(Article.trust_score))
                .limit(limit)
            )
            topic_result = await db.execute(topic_query)
            existing_ids = {c["id"] for c in candidates}
            for row in topic_result.all():
                art = row[0]
                source_name = row[1]
                if str(art.id) in existing_ids:
                    continue
                extractive = (
                    art.metadata_.get("extractive_summary") if art.metadata_ else None
                )
                candidates.append(
                    {
                        **_article_to_response(art, source_name, extractive).__dict__,
                        "similarity": None,
                    }
                )
                if len(candidates) >= limit:
                    break

    return {"related": candidates[:limit]}


@router.get("/{article_id}/suggest-questions")
async def suggest_questions(
    article_id: UUID,
    language: str = Query("en"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Generate context-aware suggested questions based on AI summary or article content."""
    result = await db.execute(
        select(Article).where(Article.id == article_id, Article.is_deleted == False)
    )
    article = result.scalar_one_or_none()
    if not article:
        raise HTTPException(status_code=404, detail="Article not found")

    title = article.title or ""

    # Prefer stored AI summary for richer context; fall back to plaintext snippet
    summary_result = await db.execute(
        select(Summary.text)
        .where(
            Summary.article_id == article_id,
            Summary.angle == SummaryAngle.SUMMARY,
        )
        .order_by(Summary.created_at.desc())
        .limit(1)
    )
    context = summary_result.scalar_one_or_none()
    if not context:
        if article.metadata_ and article.metadata_.get("extractive_summary"):
            context = article.metadata_["extractive_summary"][:1500]
        elif article.plaintext:
            context = article.plaintext[:1500]
        else:
            context = title

    # Try AI-generated questions
    try:
        from app.services import ai_service

        ai_questions = await ai_service.suggest_questions_ai(title, context, language)
        if ai_questions:
            return {"suggestions": ai_questions}
    except Exception:
        pass  # Fall through to templates

    # Template fallback
    topics = article.topics or []
    snippet = context[:500]
    suggestions = []
    if title:
        suggestions.append(f'What are the key takeaways from "{title[:60]}"?')
    if topics:
        topic_str = (
            topics[0]
            if len(topics) == 1
            else f"{topics[0]} and {topics[1]}"
            if len(topics) >= 2
            else ""
        )
        if topic_str:
            suggestions.append(
                f"How does this relate to recent developments in {topic_str}?"
            )
    suggestions.append("Who are the main stakeholders and how are they affected?")
    if any(
        kw in (title + " " + snippet).lower()
        for kw in ["announce", "launch", "release", "introduce", "unveil"]
    ):
        suggestions.append("What problem does this solve and who benefits?")
    elif any(
        kw in (title + " " + snippet).lower()
        for kw in ["regulation", "law", "policy", "government", "ban"]
    ):
        suggestions.append("What are the potential consequences of this policy?")
    elif any(
        kw in (title + " " + snippet).lower()
        for kw in ["research", "study", "findings", "discover"]
    ):
        suggestions.append("What are the limitations of this research?")
    else:
        suggestions.append("What are the counterarguments to this?")
    suggestions.append("What could happen next?")
    return {"suggestions": suggestions[:4]}
