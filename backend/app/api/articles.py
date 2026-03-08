from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from openai import RateLimitError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, desc, asc, or_
from sqlalchemy.dialects.postgresql import JSONB
from app.database import get_db
from app.api.deps import get_current_user
from app.models.user import User
from app.models.article import Article, ArticleStatus
from app.models.summary import Summary, SummaryAngle
from app.models.source import Source
from app.models.bookmark import Bookmark
from app.models.user_preference import UserPreference
from app.services import seen_service
from app.schemas.article import ArticleResponse, UnseenResponse, MarkSeenRequest
from app.config import settings

router = APIRouter()


def _article_to_response(
    article: Article,
    source_name: str = None,
    extractive: str = None,
    angles: list[str] = None,
    is_bookmarked: bool = False,
    relevance_score: float = None,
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
    )


@router.get("/unseen-count")
async def get_unseen_count(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Lightweight endpoint: returns just the count of unseen articles for polling."""
    seen_ids = await seen_service.get_seen_article_ids(current_user.id, db)
    query = (
        select(func.count())
        .select_from(Article)
        .join(Source, Article.source_id == Source.id)
        .where(
            Article.is_deleted == False,
            Article.status != ArticleStatus.REMOVED,
            or_(Source.user_id == None, Source.user_id == current_user.id),
        )
    )
    if seen_ids:
        query = query.where(Article.id.notin_(seen_ids))
    count = (await db.execute(query)).scalar() or 0
    return {"unseen_count": count}


@router.get("/unseen", response_model=UnseenResponse)
async def get_unseen_articles(
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    trust_min: float = Query(0.0, ge=0.0, le=1.0),
    sort_by: str = Query("date", pattern="^(date|trust|reading_time|relevance)$"),
    sort_order: str = Query("desc", pattern="^(asc|desc)$"),
    source_id: str = Query(None),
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

    # Query unseen articles (only from global or user-owned sources)
    query = (
        select(Article, Source.name)
        .join(Source, Article.source_id == Source.id)
        .where(
            Article.is_deleted == False,
            Article.status != ArticleStatus.REMOVED,
            or_(Source.user_id == None, Source.user_id == current_user.id),
        )
    )

    if effective_trust_min > 0:
        query = query.where(Article.trust_score >= effective_trust_min)

    if source_id:
        query = query.where(Article.source_id == UUID(source_id))

    # Apply personalization filters from preferences
    if user_pref:
        if user_pref.blocked_source_ids:
            query = query.where(Article.source_id.notin_(user_pref.blocked_source_ids))
        # Filter by blocked topics
        if user_pref.blocked_topics:
            for topic in user_pref.blocked_topics:
                query = query.where(
                    or_(
                        Article.topics == None,
                        ~Article.topics.op("@>")(func.cast(f'["{topic}"]', JSONB)),
                    )
                )
        # Filter by preferred topics (only show matching articles when user has preferences)
        if user_pref.preferred_topics and user_pref.personalization_enabled:
            topic_conditions = [
                Article.topics.op("@>")(func.cast(f'["{t}"]', JSONB))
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
        query = query.order_by(distance.asc())  # lowest distance = most relevant
    else:
        # Standard sorting
        if sort_by == "trust":
            order_col = Article.trust_score
        elif sort_by == "reading_time":
            order_col = Article.ingested_at
        else:
            order_col = Article.ingested_at

        if sort_order == "asc":
            query = query.order_by(asc(order_col))
        else:
            query = query.order_by(desc(order_col))

    query = query.offset(offset).limit(limit)
    result = await db.execute(query)
    rows = result.all()

    # Build responses with extractive summaries
    articles = []
    for article, source_name in rows:
        # Get extractive summary from Summary table
        summary_result = await db.execute(
            select(Summary.text)
            .where(
                Summary.article_id == article.id,
                Summary.angle == SummaryAngle.SUMMARY,
            )
            .limit(1)
        )
        extractive = summary_result.scalar_one_or_none()

        # Fallback: use metadata extractive_summary
        if not extractive and article.metadata_:
            extractive = article.metadata_.get("extractive_summary")

        # Get available angles
        angles_result = await db.execute(
            select(Summary.angle).where(Summary.article_id == article.id)
        )
        angles = [row[0].value for row in angles_result.all()]

        articles.append(
            _article_to_response(
                article,
                source_name,
                extractive,
                angles,
                is_bookmarked=article.id in bookmarked_ids,
            )
        )

    return UnseenResponse(
        articles=articles,
        total_unseen=total_unseen,
        has_more=(offset + limit) < total_unseen,
    )


@router.get("/{article_id}")
async def get_article(
    article_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get full article detail."""
    result = await db.execute(
        select(Article, Source.name)
        .join(Source, Article.source_id == Source.id)
        .where(
            Article.id == UUID(article_id),
            Article.is_deleted == False,
            or_(Source.user_id == None, Source.user_id == current_user.id),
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
    article_id: str,
    body: MarkSeenRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Mark an article as seen."""
    result = await db.execute(select(Article).where(Article.id == UUID(article_id)))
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
    return {"status": "ok"}


@router.get("/{article_id}/summary")
async def get_article_summary(
    article_id: str,
    angle: str = Query("summary"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get a specific angle summary for an article. Generates on-demand if not cached."""
    try:
        summary_angle = SummaryAngle(angle)
    except ValueError:
        raise HTTPException(status_code=400, detail=f"Invalid angle: {angle}")

    # Check if summary already exists (cached)
    result = await db.execute(
        select(Summary).where(
            Summary.article_id == UUID(article_id),
            Summary.angle == summary_angle,
        )
    )
    summary = result.scalar_one_or_none()

    if summary:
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

    # On-demand generation: check AI usage limits
    from app.services import usage_service, ai_service

    await usage_service.check_usage(current_user, db)

    # Fetch article for plaintext
    art_result = await db.execute(
        select(Article).where(
            Article.id == UUID(article_id), Article.is_deleted == False
        )
    )
    article = art_result.scalar_one_or_none()
    if not article or not article.plaintext:
        raise HTTPException(
            status_code=400, detail="Article text not available for summary"
        )

    try:
        result_data = await ai_service.multi_angle_summary(
            article.plaintext, summary_angle
        )
    except RateLimitError:
        raise HTTPException(
            status_code=503, detail="AI service quota exceeded — please try again later"
        )
    if not result_data:
        raise HTTPException(status_code=503, detail="AI service unavailable")

    # Increment usage only after successful AI call
    await usage_service.increment_usage(current_user, db)

    summary_text, paragraphs_used = result_data
    new_summary = Summary(
        article_id=article.id,
        angle=summary_angle,
        text=summary_text,
        model=settings.OPENAI_MODEL,
        source_offsets=paragraphs_used,
        confidence=0.85,
    )
    db.add(new_summary)
    await db.flush()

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
    article_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get anchor mappings for an article's summaries."""
    from app.services import anchor_service
    from app.schemas.summary import AnchorResponse

    anchors = await anchor_service.get_anchors_for_article(UUID(article_id), db)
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
    article_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Toggle bookmark on an article. Returns new bookmark state."""
    article_uuid = UUID(article_id)
    result = await db.execute(
        select(Bookmark).where(
            Bookmark.user_id == current_user.id,
            Bookmark.article_id == article_uuid,
        )
    )
    existing = result.scalar_one_or_none()
    if existing:
        await db.delete(existing)
        return {"bookmarked": False}
    else:
        bookmark = Bookmark(user_id=current_user.id, article_id=article_uuid)
        db.add(bookmark)

        # Bookmarking is a strong interest signal — update interest profile
        article_result = await db.execute(
            select(Article).where(Article.id == article_uuid)
        )
        article = article_result.scalar_one_or_none()
        if article:
            from app.services import personalization_service

            await personalization_service.update_interest_embedding(
                current_user.id, article, db
            )

        return {"bookmarked": True}


@router.get("/bookmarks/list", response_model=list[ArticleResponse])
async def get_bookmarks(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get all bookmarked articles."""
    result = await db.execute(
        select(Article, Source.name, Bookmark.created_at)
        .join(Source, Article.source_id == Source.id)
        .join(Bookmark, Bookmark.article_id == Article.id)
        .where(
            Bookmark.user_id == current_user.id,
            Article.is_deleted == False,
        )
        .order_by(desc(Bookmark.created_at))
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
    return articles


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
    result = await db.execute(
        select(Article, Source.name)
        .join(Source, Article.source_id == Source.id)
        .where(
            Article.is_deleted == False,
            or_(Source.user_id == None, Source.user_id == current_user.id),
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
    article_id: str,
    body: dict,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Ask a question about an article. Uses the article content as context."""
    question = body.get("question", "").strip()
    if not question or len(question) > 500:
        raise HTTPException(
            status_code=400, detail="Question is required (max 500 chars)"
        )

    result = await db.execute(
        select(Article).where(
            Article.id == UUID(article_id), Article.is_deleted == False
        )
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

    await usage_service.check_qa_usage(current_user, db)

    from app.services import ai_service

    try:
        answer = await ai_service.answer_question(article.plaintext, question)
    except RateLimitError:
        raise HTTPException(
            status_code=503, detail="AI service quota exceeded — please try again later"
        )
    if not answer:
        raise HTTPException(status_code=503, detail="AI service unavailable")

    # Increment Q&A usage only after successful AI call
    await usage_service.increment_qa_usage(current_user, db)

    # Q&A is a strong engagement signal — update interest profile
    from app.services import personalization_service

    await personalization_service.update_interest_embedding(
        current_user.id, article, db
    )

    return {"question": question, "answer": answer}


@router.post("/{article_id}/ask-stream")
async def ask_about_article_stream(
    article_id: str,
    body: dict,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Stream a Q&A answer about an article via SSE."""
    question = body.get("question", "").strip()
    if not question or len(question) > 500:
        raise HTTPException(
            status_code=400, detail="Question is required (max 500 chars)"
        )

    result = await db.execute(
        select(Article).where(
            Article.id == UUID(article_id), Article.is_deleted == False
        )
    )
    article = result.scalar_one_or_none()
    if not article:
        raise HTTPException(status_code=404, detail="Article not found")
    if not article.plaintext:
        raise HTTPException(
            status_code=400, detail="Article text not available for Q&A"
        )

    from app.services import usage_service

    await usage_service.check_qa_usage(current_user, db)
    await db.commit()

    from app.services import ai_service
    import json as _json

    async def _event_stream():
        full_answer = []
        try:
            async for chunk in ai_service.answer_question_stream(
                article.plaintext, question
            ):
                full_answer.append(chunk)
                yield f"data: {_json.dumps({'chunk': chunk})}\n\n"
            # Increment Q&A usage only after successful streaming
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
        except RateLimitError:
            yield f"data: {_json.dumps({'error': 'AI service quota exceeded — please try again later'})}\n\n"
        except Exception:
            yield f"data: {_json.dumps({'error': 'AI service unavailable'})}\n\n"

    return StreamingResponse(_event_stream(), media_type="text/event-stream")


@router.get("/{article_id}/summary-stream")
async def get_article_summary_stream(
    article_id: str,
    angle: str = Query("summary"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Stream an AI summary for an article via SSE."""
    try:
        summary_angle = SummaryAngle(angle)
    except ValueError:
        raise HTTPException(status_code=400, detail=f"Invalid angle: {angle}")

    # Check cache first
    result = await db.execute(
        select(Summary).where(
            Summary.article_id == UUID(article_id),
            Summary.angle == summary_angle,
        )
    )
    cached = result.scalar_one_or_none()
    if cached:
        import json as _json

        async def _cached_stream():
            yield f"data: {_json.dumps({'chunk': cached.text})}\n\n"
            yield f"data: {_json.dumps({'done': True, 'cached': True})}\n\n"

        return StreamingResponse(_cached_stream(), media_type="text/event-stream")

    from app.services import usage_service

    await usage_service.check_usage(current_user, db)

    art_result = await db.execute(
        select(Article).where(
            Article.id == UUID(article_id), Article.is_deleted == False
        )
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
                article.plaintext, summary_angle
            ):
                full_text.append(chunk)
                yield f"data: {_json.dumps({'chunk': chunk})}\n\n"

            # Save to cache + increment usage after success
            from app.database import AsyncSessionLocal

            async with AsyncSessionLocal() as save_db:
                new_summary = Summary(
                    article_id=article.id,
                    angle=summary_angle,
                    text="".join(full_text),
                    model=settings.OPENAI_MODEL,
                    source_offsets=[],
                    confidence=0.85,
                )
                save_db.add(new_summary)
                from sqlalchemy import select as _sel
                from app.models.user import User as _U

                u = (
                    await save_db.execute(_sel(_U).where(_U.id == current_user.id))
                ).scalar_one()
                usage_info = await usage_service.increment_usage(u, save_db)
                await save_db.commit()

            yield f"data: {_json.dumps({'done': True, 'usage': usage_info})}\n\n"
        except RateLimitError:
            yield f"data: {_json.dumps({'error': 'AI service quota exceeded — please try again later'})}\n\n"
        except Exception:
            yield f"data: {_json.dumps({'error': 'AI service unavailable'})}\n\n"

    return StreamingResponse(_event_stream(), media_type="text/event-stream")
