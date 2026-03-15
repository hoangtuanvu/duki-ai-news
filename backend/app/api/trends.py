"""Trends API — trending topics and trend detection."""

import logging
from datetime import datetime, timezone, timedelta
from collections import Counter
from fastapi import APIRouter, Depends, Query
from sqlalchemy import select, desc
from sqlalchemy.ext.asyncio import AsyncSession
from openai import AsyncOpenAI

from app.api.deps import get_optional_user, get_current_user
from app.config import settings
from app.database import get_db
from app.models.trend import Trend
from app.models.article import Article, ArticleStatus
from app.models.source import Source
from app.models.user import User
from app.services.usage_service import (
    check_credits,
    deduct_credits,
    _maybe_refill_monthly,
)

logger = logging.getLogger(__name__)

_ai_client = (
    AsyncOpenAI(api_key=settings.OPENAI_API_KEY) if settings.OPENAI_API_KEY else None
)

router = APIRouter()


@router.get("/")
async def get_trends(
    limit: int = Query(10, le=30),
    user=Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    """Get current trending topics, sorted by score."""
    q = select(Trend).order_by(desc(Trend.score)).limit(limit)
    result = await db.execute(q)
    trends = result.scalars().all()

    # If no pre-computed trends, compute on the fly from recent articles
    if not trends:
        since = datetime.now(timezone.utc) - timedelta(days=7)
        aq = (
            select(Article.topics, Article.title, Article.id, Article.url)
            .where(
                Article.is_deleted == False,
                Article.status == ArticleStatus.READY,
                Article.ingested_at >= since,
            )
            .order_by(desc(Article.ingested_at))
            .limit(200)
        )
        aresult = await db.execute(aq)
        rows = aresult.all()

        topic_counts: Counter = Counter()
        topic_articles: dict[str, list] = {}
        for topics, title, aid, url in rows:
            if topics:
                for t in topics:
                    topic_counts[t] += 1
                    if t not in topic_articles:
                        topic_articles[t] = []
                    if len(topic_articles[t]) < 5:
                        topic_articles[t].append(str(aid))

        live_trends = []
        for topic, count in topic_counts.most_common(limit):
            live_trends.append(
                {
                    "id": topic.lower().replace(" ", "-"),
                    "topic": topic,
                    "score": float(count),
                    "article_count": count,
                    "description": None,
                    "article_ids": topic_articles.get(topic, []),
                    "window_start": since.isoformat(),
                    "window_end": datetime.now(timezone.utc).isoformat(),
                    "created_at": datetime.now(timezone.utc).isoformat(),
                }
            )
        return {"trends": live_trends, "total": len(live_trends)}

    return {
        "trends": [
            {
                "id": str(t.id),
                "topic": t.topic,
                "score": t.score,
                "article_count": t.article_count,
                "description": t.description,
                "article_ids": t.article_ids or [],
                "window_start": t.window_start.isoformat() if t.window_start else None,
                "window_end": t.window_end.isoformat() if t.window_end else None,
                "created_at": t.created_at.isoformat() if t.created_at else None,
            }
            for t in trends
        ],
        "total": len(trends),
    }


@router.get("/summary")
async def get_trends_summary(
    limit: int = Query(10, le=20),
    language: str = Query("en"),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Generate an AI summary of trending topics with evidence."""
    _maybe_refill_monthly(user)
    await check_credits(user, "summary", db)
    # Gather recent articles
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
        )
        .order_by(desc(Article.ingested_at))
        .limit(300)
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

    # Build context for the AI
    context_parts = []
    trends_data = []
    for topic, count in top_topics:
        articles = topic_articles.get(topic, [])
        article_titles = [a["title"] for a in articles if a["title"]]
        sources = list({a["source_name"] for a in articles if a["source_name"]})
        context_parts.append(
            f"- **{topic}** ({count} articles, sources: {', '.join(sources[:3])})\n"
            f"  Articles: {'; '.join(article_titles[:3])}"
        )
        trends_data.append(
            {
                "id": topic.lower().replace(" ", "-"),
                "topic": topic,
                "score": float(count),
                "article_count": count,
                "article_ids": [a["id"] for a in articles],
                "evidence_articles": articles[:3],
                "source_names": sources[:5],
            }
        )

    lang_name = "Vietnamese" if language.startswith("vi") else "English"
    summary_text = ""
    if _ai_client:
        try:
            resp = await _ai_client.chat.completions.create(
                model=settings.OPENAI_MODEL,
                messages=[
                    {
                        "role": "system",
                        "content": (
                            f"You are a trend analyst for a news platform. "
                            f"Summarize the top trending topics below. "
                            f"For each top topic, briefly explain WHY it is trending "
                            f"(what events/developments are driving it) using the article titles as evidence. "
                            f"Use Markdown with bold for topic names. "
                            f"Be concise (2-3 sentences per topic). "
                            f"Respond in {lang_name}."
                        ),
                    },
                    {
                        "role": "user",
                        "content": "Trending topics this week:\n\n"
                        + "\n".join(context_parts),
                    },
                ],
                temperature=0.3,
                max_tokens=600,
            )
            summary_text = resp.choices[0].message.content or ""
        except Exception as e:
            logger.warning("Trends summary AI error: %s", e)

    deduct_result = await deduct_credits(user, "summary", db)
    return {
        "summary": summary_text,
        "trends": trends_data,
        "total": len(trends_data),
        "credits_remaining": deduct_result["credits_balance"],
    }


@router.get("/topic-summary")
async def get_topic_summary(
    topic: str = Query(..., min_length=1, max_length=200),
    language: str = Query("en"),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Generate an AI summary for a specific trending topic."""
    _maybe_refill_monthly(user)
    await check_credits(user, "summary", db)
    since = datetime.now(timezone.utc) - timedelta(days=7)
    topic_lower = topic.lower()

    aq = (
        select(Article.title, Article.url, Source.name, Article.plaintext)
        .join(Source, Source.id == Article.source_id, isouter=True)
        .where(
            Article.is_deleted == False,
            Article.status == ArticleStatus.READY,
            Article.ingested_at >= since,
        )
        .order_by(desc(Article.ingested_at))
        .limit(200)
    )
    aresult = await db.execute(aq)
    rows = aresult.all()

    # Filter articles matching the topic
    relevant = []
    for title, url, source_name, plaintext in rows:
        if title and topic_lower in title.lower():
            relevant.append((title, url, source_name, plaintext))
        elif plaintext and topic_lower in plaintext[:1000].lower():
            relevant.append((title, url, source_name, plaintext))
        if len(relevant) >= 10:
            break

    if not relevant:
        return {"summary": "", "topic": topic}

    context_parts = []
    for title, url, source_name, plaintext in relevant:
        snippet = (plaintext or "")[:300]
        context_parts.append(f"[{title}] (Source: {source_name})\n{snippet}")

    context = "\n---\n".join(context_parts)
    lang_name = "Vietnamese" if language.startswith("vi") else "English"

    summary_text = ""
    if _ai_client:
        try:
            resp = await _ai_client.chat.completions.create(
                model=settings.OPENAI_MODEL,
                messages=[
                    {
                        "role": "system",
                        "content": (
                            f"You are a news analyst. Summarize what is happening with the topic '{topic}' "
                            f"based on the articles below. Explain the key developments, why it matters, "
                            f"and what's driving the news. Use Markdown with bold for key facts. "
                            f"Be concise (3-5 sentences). Respond in {lang_name}."
                        ),
                    },
                    {
                        "role": "user",
                        "content": f"Topic: {topic}\n\nArticles:\n{context}",
                    },
                ],
                temperature=0.3,
                max_tokens=400,
            )
            summary_text = resp.choices[0].message.content or ""
        except Exception as e:
            logger.warning("Topic summary AI error: %s", e)

    deduct_result = await deduct_credits(user, "summary", db)
    return {
        "summary": summary_text,
        "topic": topic,
        "credits_remaining": deduct_result["credits_balance"],
    }


@router.get("/summary-stream")
async def get_trends_summary_stream(
    limit: int = Query(10, le=20),
    language: str = Query("en"),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Stream AI trend summary via SSE."""
    import json as _json
    from fastapi.responses import StreamingResponse

    _maybe_refill_monthly(user)
    await check_credits(user, "summary", db)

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
        )
        .order_by(desc(Article.ingested_at))
        .limit(300)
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

    context_parts: list[str] = []
    trends_data: list[dict] = []
    for topic, count in top_topics:
        articles = topic_articles.get(topic, [])
        article_titles = [a["title"] for a in articles if a["title"]]
        sources = list({a["source_name"] for a in articles if a["source_name"]})
        context_parts.append(
            f"- **{topic}** ({count} articles, sources: {', '.join(sources[:3])})\n"
            f"  Articles: {'; '.join(article_titles[:3])}"
        )
        trends_data.append(
            {
                "id": topic.lower().replace(" ", "-"),
                "topic": topic,
                "score": float(count),
                "article_count": count,
                "article_ids": [a["id"] for a in articles],
                "evidence_articles": articles[:3],
                "source_names": sources[:5],
            }
        )

    lang_name = "Vietnamese" if language.startswith("vi") else "English"
    user_id = user.id
    await db.commit()

    if not _ai_client or not context_parts:

        async def _empty_stream():
            yield f"data: {_json.dumps({'done': True, 'trends': trends_data})}\n\n"

        return StreamingResponse(_empty_stream(), media_type="text/event-stream")

    async def _event_stream():
        try:
            stream = await _ai_client.chat.completions.create(
                model=settings.OPENAI_MODEL,
                messages=[
                    {
                        "role": "system",
                        "content": (
                            f"You are a trend analyst for a news platform. "
                            f"Summarize the top trending topics below. "
                            f"For each top topic, briefly explain WHY it is trending "
                            f"(what events/developments are driving it) using the article titles as evidence. "
                            f"Use Markdown with bold for topic names. "
                            f"Be concise (2-3 sentences per topic). "
                            f"Respond in {lang_name}."
                        ),
                    },
                    {
                        "role": "user",
                        "content": "Trending topics this week:\n\n"
                        + "\n".join(context_parts),
                    },
                ],
                temperature=0.3,
                max_tokens=600,
                stream=True,
            )
            async for chunk in stream:
                delta = chunk.choices[0].delta.content or ""
                if delta:
                    yield f"data: {_json.dumps({'chunk': delta})}\n\n"

            from app.database import AsyncSessionLocal
            from sqlalchemy import select as _sel
            from app.models.user import User as _U

            async with AsyncSessionLocal() as fin_db:
                u = (
                    await fin_db.execute(_sel(_U).where(_U.id == user_id))
                ).scalar_one()
                fin_deduct = await deduct_credits(u, "summary", fin_db)
                await fin_db.commit()
            yield f"data: {_json.dumps({'done': True, 'trends': trends_data, 'credits_remaining': fin_deduct['credits_balance']})}\n\n"
        except Exception as e:
            logger.warning("Trends summary stream error: %s", e)
            yield f"data: {_json.dumps({'error': 'AI service unavailable'})}\n\n"

    return StreamingResponse(_event_stream(), media_type="text/event-stream")


@router.get("/topic-summary-stream")
async def get_topic_summary_stream(
    topic: str = Query(..., min_length=1, max_length=200),
    language: str = Query("en"),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Stream an AI summary for a specific trending topic via SSE."""
    import json as _json
    from fastapi.responses import StreamingResponse

    _maybe_refill_monthly(user)
    await check_credits(user, "summary", db)

    since = datetime.now(timezone.utc) - timedelta(days=7)
    topic_lower = topic.lower()

    aq = (
        select(Article.title, Article.url, Source.name, Article.plaintext)
        .join(Source, Source.id == Article.source_id, isouter=True)
        .where(
            Article.is_deleted == False,
            Article.status == ArticleStatus.READY,
            Article.ingested_at >= since,
        )
        .order_by(desc(Article.ingested_at))
        .limit(200)
    )
    aresult = await db.execute(aq)
    rows = aresult.all()

    relevant = []
    for title, url, source_name, plaintext in rows:
        if title and topic_lower in title.lower():
            relevant.append((title, url, source_name, plaintext))
        elif plaintext and topic_lower in plaintext[:1000].lower():
            relevant.append((title, url, source_name, plaintext))
        if len(relevant) >= 10:
            break

    lang_name = "Vietnamese" if language.startswith("vi") else "English"
    user_id = user.id
    await db.commit()

    if not relevant or not _ai_client:

        async def _empty_stream():
            yield f"data: {_json.dumps({'done': True, 'topic': topic})}\n\n"

        return StreamingResponse(_empty_stream(), media_type="text/event-stream")

    context_parts = []
    for title, url, source_name, plaintext in relevant:
        snippet = (plaintext or "")[:300]
        context_parts.append(f"[{title}] (Source: {source_name})\n{snippet}")
    context = "\n---\n".join(context_parts)

    async def _event_stream():
        try:
            stream = await _ai_client.chat.completions.create(
                model=settings.OPENAI_MODEL,
                messages=[
                    {
                        "role": "system",
                        "content": (
                            f"You are a news analyst. Summarize what is happening with the topic '{topic}' "
                            f"based on the articles below. Explain the key developments, why it matters, "
                            f"and what's driving the news. Use Markdown with bold for key facts. "
                            f"Be concise (3-5 sentences). Respond in {lang_name}."
                        ),
                    },
                    {
                        "role": "user",
                        "content": f"Topic: {topic}\n\nArticles:\n{context}",
                    },
                ],
                temperature=0.3,
                max_tokens=400,
                stream=True,
            )
            async for chunk in stream:
                delta = chunk.choices[0].delta.content or ""
                if delta:
                    yield f"data: {_json.dumps({'chunk': delta})}\n\n"

            from app.database import AsyncSessionLocal
            from sqlalchemy import select as _sel
            from app.models.user import User as _U

            async with AsyncSessionLocal() as fin_db:
                u = (
                    await fin_db.execute(_sel(_U).where(_U.id == user_id))
                ).scalar_one()
                fin_deduct = await deduct_credits(u, "summary", fin_db)
                await fin_db.commit()
            yield f"data: {_json.dumps({'done': True, 'topic': topic, 'credits_remaining': fin_deduct['credits_balance']})}\n\n"
        except Exception as e:
            logger.warning("Topic summary stream error: %s", e)
            yield f"data: {_json.dumps({'error': 'AI service unavailable'})}\n\n"

    return StreamingResponse(_event_stream(), media_type="text/event-stream")
