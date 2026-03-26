"""Trends API — trending topics and trend detection."""

import logging
import math
from datetime import datetime, timezone, timedelta
from urllib.parse import urlparse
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

# ── Trend signal computation ─────────────────────────────────────────────────

_HALF_LIFE_HOURS = 12.0  # recency decay half-life


def _extract_domain(url: str | None) -> str:
    """Return the registerable hostname without www. prefix."""
    if not url:
        return ""
    try:
        host = urlparse(url).hostname or ""
        return host.removeprefix("www.")
    except Exception:
        return ""


def _normalize_topic(topic: str) -> str:
    """Normalize a topic key for stable grouping/matching."""
    return " ".join(topic.strip().lower().split())


def _build_signal_reason(signals: dict) -> str:
    """Build a short deterministic explanation for why a topic is trending."""
    parts: list[str] = []
    velocity = float(signals.get("velocity", 1.0) or 1.0)
    source_count = int(signals.get("source_count", 0) or 0)
    domains = int(signals.get("unique_domains", 0) or 0)
    recency = float(signals.get("recency_score", 0.0) or 0.0)

    if velocity >= 3.0:
        parts.append("coverage velocity is spiking")
    elif velocity >= 1.5:
        parts.append("coverage is accelerating")
    elif velocity < 0.5:
        parts.append("coverage momentum is cooling")
    else:
        parts.append("coverage is steady")

    if source_count >= 5 or domains >= 5:
        parts.append("multiple independent outlets are covering it")
    elif source_count >= 2:
        parts.append("cross-source pickup is developing")

    if recency >= 0.6:
        parts.append("fresh reporting is driving attention")

    return ("; ".join(parts)).capitalize() + "."


def _build_live_trends_from_rows(
    rows: list,
    now: datetime,
    since: datetime,
    limit: int,
) -> list[dict]:
    """Build live trends using signal scoring from raw article rows."""
    topic_articles: dict[str, list[dict]] = {}
    topic_article_ids: dict[str, list[str]] = {}
    topic_display: dict[str, str] = {}

    for row in rows:
        # Accept both legacy 6-column rows and new 7-column rows.
        if len(row) == 7:
            topics, title, aid, url, source_name, source_url, ingested_at = row
        elif len(row) == 6:
            topics, title, aid, url, source_name, ingested_at = row
            source_url = None
        else:
            logger.warning("Skipping unexpected trends row shape: %s", len(row))
            continue
        if not topics:
            continue
        for raw_topic in topics:
            if not raw_topic or not raw_topic.strip():
                continue
            topic_key = _normalize_topic(raw_topic)
            if not topic_key:
                continue
            topic_display.setdefault(topic_key, raw_topic.strip())
            bucket = topic_articles.setdefault(topic_key, [])
            ids = topic_article_ids.setdefault(topic_key, [])
            bucket.append(
                {
                    "id": str(aid),
                    "title": title,
                    "url": url,
                    "source_name": source_name,
                    "source_url": source_url,
                    "ingested_at": ingested_at,
                }
            )
            if len(ids) < 5:
                ids.append(str(aid))

    live_trends: list[dict] = []
    for topic_key, arts in topic_articles.items():
        sorted_arts = sorted(
            arts,
            key=lambda a: a["ingested_at"] or datetime.min.replace(tzinfo=timezone.utc),
            reverse=True,
        )
        signals = _compute_trend_signals(sorted_arts, now)
        unique_sources = list(
            {a["source_name"] for a in sorted_arts if a.get("source_name")}
        )
        evidence_articles = [
            {
                "id": a["id"],
                "title": a["title"],
                "url": a["url"],
                "source_name": a["source_name"],
                "published_at": a["ingested_at"].isoformat()
                if a.get("ingested_at")
                else None,
            }
            for a in sorted_arts[:3]
        ]
        live_trends.append(
            {
                "id": topic_key.replace(" ", "-"),
                "topic": topic_display.get(topic_key, topic_key),
                "score": signals["composite_score"],
                "article_count": len(sorted_arts),
                "description": None,
                "article_ids": topic_article_ids.get(topic_key, []),
                "window_start": since.isoformat(),
                "window_end": now.isoformat(),
                "created_at": now.isoformat(),
                "velocity": signals["velocity"],
                "source_count": signals["source_count"],
                "unique_domains": signals["unique_domains"],
                "recency_score": signals["recency_score"],
                "is_emerging": signals["is_emerging"],
                "momentum_label": signals["momentum_label"],
                "signal_reason": _build_signal_reason(signals),
                "evidence_articles": evidence_articles,
                "source_names": unique_sources[:5],
            }
        )

    live_trends.sort(
        key=lambda x: (
            float(x.get("score", 0)),
            int(x.get("article_count", 0)),
            int(x.get("source_count", 0)),
        ),
        reverse=True,
    )
    return live_trends[:limit]


def _compute_trend_signals(
    articles: list[dict],
    now: datetime,
) -> dict:
    """
    Compute multi-factor trend signals for a single topic.

    Formula:
        composite = velocity * 0.40 + source_diversity * 0.35 + recency * 0.25

    velocity      – coverage rate in last 6 h vs baseline 6-day hourly average.
                    Values ≥ 3.0 → "surging".
    source_diversity – unique sources / sqrt(total articles), capped at 1.0.
                    Penalises single-outlet spam.
    recency       – exponential decay sum (half-life 12 h), normalised to [0, 1].

    Parameters
    ----------
    articles : list of dicts with keys ingested_at (datetime, tz-aware),
               source_name (str | None), source_url (str | None).
    now      : current UTC datetime.
    """
    if not articles:
        return {
            "velocity": 1.0,
            "source_count": 0,
            "unique_domains": 0,
            "recency_score": 0.0,
            "composite_score": 0.0,
            "is_emerging": False,
            "momentum_label": "sustained",
        }

    cutoff_6h = now - timedelta(hours=6)
    cutoff_7d = now - timedelta(days=7)
    cutoff_3d = now - timedelta(days=3)

    recent_6h = [a for a in articles if a["ingested_at"] >= cutoff_6h]
    prev_6d = [a for a in articles if cutoff_7d <= a["ingested_at"] < cutoff_6h]

    # Velocity: compare last-6h rate with the prior-6-day baseline rate.
    # prev_6d spans from cutoff_7d to cutoff_6h → a fixed 162-hour window.
    BASELINE_HOURS = 162.0  # 7d * 24h - 6h
    baseline_rate = len(prev_6d) / BASELINE_HOURS if prev_6d else 0.0
    recent_rate = len(recent_6h) / 6.0
    if baseline_rate > 0:
        velocity = recent_rate / baseline_rate
    elif recent_6h:
        velocity = 3.0  # new topic with no baseline → treat as surging
    else:
        velocity = 1.0

    # Source breadth
    source_names = {a["source_name"] for a in articles if a.get("source_name")}
    domains = {_extract_domain(a.get("source_url")) for a in articles}
    domains.discard("")

    # Source diversity score: normalised so that 1 source out of N articles → near 0
    source_diversity = min(len(source_names) / math.sqrt(max(len(articles), 1)), 1.0)

    # Recency: exponential decay, half-life 12 h, normalised to article count
    decay_sum = sum(
        math.exp(
            -max((now - a["ingested_at"]).total_seconds(), 0)
            / 3600.0
            / _HALF_LIFE_HOURS
            * math.log(2)
        )
        for a in articles
        if a["ingested_at"] >= cutoff_7d
    )
    recency_norm = decay_sum / max(len(articles), 1)

    # Composite score
    composite = velocity * 0.40 + source_diversity * 0.35 + recency_norm * 0.25

    # Momentum label
    oldest = min(a["ingested_at"] for a in articles)
    is_emerging = oldest >= cutoff_3d and len(source_names) >= 2
    if velocity >= 3.0:
        momentum_label = "surging"
    elif is_emerging:
        momentum_label = "emerging"
    elif velocity < 0.5:
        momentum_label = "cooling"
    else:
        momentum_label = "sustained"

    return {
        "velocity": round(velocity, 2),
        "source_count": len(source_names),
        "unique_domains": len(domains),
        "recency_score": round(recency_norm, 3),
        "composite_score": round(composite, 4),
        "is_emerging": is_emerging,
        "momentum_label": momentum_label,
    }


@router.get("/")
async def get_trends(
    limit: int = Query(10, le=30),
    user=Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    """Get trending topics sorted by composite signal score (velocity × breadth × recency)."""
    q = select(Trend).order_by(desc(Trend.score)).limit(limit)
    result = await db.execute(q)
    trends = result.scalars().all()

    # Always compute live signals (pre-computed rows may lack velocity fields)
    now = datetime.now(timezone.utc)
    since = now - timedelta(days=7)
    aq = (
        select(
            Article.topics,
            Article.title,
            Article.id,
            Article.url,
            Source.name,
            Source.url.label("source_url"),
            Article.ingested_at,
        )
        .join(Source, Source.id == Article.source_id, isouter=True)
        .where(
            Article.is_deleted.is_(False),
            Article.status == ArticleStatus.READY,
            Article.ingested_at >= since,
        )
        .order_by(desc(Article.ingested_at))
        .limit(400)
    )
    aresult = await db.execute(aq)
    rows = aresult.all()

    live_trends = _build_live_trends_from_rows(rows, now, since, limit)

    if live_trends:
        return {"trends": live_trends, "total": len(live_trends)}

    # Fallback to pre-computed DB rows (no live articles ingested yet)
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
                "velocity": 1.0,
                "source_count": 0,
                "unique_domains": 0,
                "recency_score": 0.0,
                "is_emerging": False,
                "momentum_label": "sustained",
                "signal_reason": "Coverage is steady.",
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
    # Gather recent articles and compute signal-ranked trends
    now = datetime.now(timezone.utc)
    since = now - timedelta(days=7)
    aq = (
        select(
            Article.topics,
            Article.title,
            Article.id,
            Article.url,
            Source.name,
            Source.url.label("source_url"),
            Article.ingested_at,
        )
        .join(Source, Source.id == Article.source_id, isouter=True)
        .where(
            Article.is_deleted.is_(False),
            Article.status == ArticleStatus.READY,
            Article.ingested_at >= since,
        )
        .order_by(desc(Article.ingested_at))
        .limit(300)
    )
    aresult = await db.execute(aq)
    rows = aresult.all()

    ranked_trends = _build_live_trends_from_rows(rows, now, since, limit)
    if not ranked_trends:
        return {"summary": "", "trends": [], "total": 0}

    # Build context for the AI
    context_parts = []
    trends_data = ranked_trends
    for trend in ranked_trends:
        topic = trend["topic"]
        count = trend["article_count"]
        article_titles = [
            a["title"] for a in trend.get("evidence_articles", []) if a.get("title")
        ]
        context_parts.append(
            f"- **{topic}** ({count} articles, {trend.get('source_count', 0)} sources, momentum: {trend.get('momentum_label', 'sustained')}, velocity: {trend.get('velocity', 1.0)}x)\n"
            f"  Articles: {'; '.join(article_titles[:3])}"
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
                            f"Use momentum/velocity and source breadth to prioritize significance, not only article volume. "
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
    topic_lower = _normalize_topic(topic)

    aq = (
        select(
            Article.title,
            Article.url,
            Source.name,
            Article.plaintext,
            Article.topics,
            Article.ingested_at,
        )
        .join(Source, Source.id == Article.source_id, isouter=True)
        .where(
            Article.is_deleted.is_(False),
            Article.status == ArticleStatus.READY,
            Article.ingested_at >= since,
        )
        .order_by(desc(Article.ingested_at))
        .limit(200)
    )
    aresult = await db.execute(aq)
    rows = aresult.all()

    # Filter articles matching the topic
    # Rank matches: exact topic tags > title contains > article body contains
    relevant: list[dict] = []
    for title, url, source_name, plaintext, topics, ingested_at in rows:
        score = 0
        normalized_topics = {_normalize_topic(tp) for tp in (topics or []) if tp}
        if topic_lower in normalized_topics:
            score += 3
        if title and topic_lower in title.lower():
            score += 2
        if plaintext and topic_lower in plaintext[:2000].lower():
            score += 1
        if score > 0:
            relevant.append(
                {
                    "score": score,
                    "title": title,
                    "url": url,
                    "source_name": source_name,
                    "plaintext": plaintext,
                    "ingested_at": ingested_at,
                }
            )

    relevant.sort(
        key=lambda r: (
            int(r["score"]),
            r["ingested_at"] or datetime.min.replace(tzinfo=timezone.utc),
        ),
        reverse=True,
    )
    relevant = relevant[:10]

    if not relevant:
        return {"summary": "", "topic": topic}

    context_parts = []
    for item in relevant:
        snippet = (item.get("plaintext") or "")[:300]
        context_parts.append(
            f"[{item.get('title')}] (Source: {item.get('source_name')})\n{snippet}"
        )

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
            Source.url.label("source_url"),
            Article.ingested_at,
        )
        .join(Source, Source.id == Article.source_id, isouter=True)
        .where(
            Article.is_deleted.is_(False),
            Article.status == ArticleStatus.READY,
            Article.ingested_at >= since,
        )
        .order_by(desc(Article.ingested_at))
        .limit(300)
    )
    aresult = await db.execute(aq)
    rows = aresult.all()

    now = datetime.now(timezone.utc)
    ranked_trends = _build_live_trends_from_rows(rows, now, since, limit)

    context_parts: list[str] = []
    trends_data: list[dict] = ranked_trends
    for trend in ranked_trends:
        topic = trend["topic"]
        count = trend["article_count"]
        article_titles = [
            a["title"] for a in trend.get("evidence_articles", []) if a.get("title")
        ]
        context_parts.append(
            f"- **{topic}** ({count} articles, {trend.get('source_count', 0)} sources, momentum: {trend.get('momentum_label', 'sustained')}, velocity: {trend.get('velocity', 1.0)}x)\n"
            f"  Articles: {'; '.join(article_titles[:3])}"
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
                            f"Use momentum/velocity and source breadth to prioritize significance, not only article volume. "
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
    topic_lower = _normalize_topic(topic)

    aq = (
        select(
            Article.title,
            Article.url,
            Source.name,
            Article.plaintext,
            Article.topics,
            Article.ingested_at,
        )
        .join(Source, Source.id == Article.source_id, isouter=True)
        .where(
            Article.is_deleted.is_(False),
            Article.status == ArticleStatus.READY,
            Article.ingested_at >= since,
        )
        .order_by(desc(Article.ingested_at))
        .limit(200)
    )
    aresult = await db.execute(aq)
    rows = aresult.all()

    relevant: list[dict] = []
    for title, url, source_name, plaintext, topics, ingested_at in rows:
        score = 0
        normalized_topics = {_normalize_topic(tp) for tp in (topics or []) if tp}
        if topic_lower in normalized_topics:
            score += 3
        if title and topic_lower in title.lower():
            score += 2
        if plaintext and topic_lower in plaintext[:2000].lower():
            score += 1
        if score > 0:
            relevant.append(
                {
                    "score": score,
                    "title": title,
                    "url": url,
                    "source_name": source_name,
                    "plaintext": plaintext,
                    "ingested_at": ingested_at,
                }
            )

    relevant.sort(
        key=lambda r: (
            int(r["score"]),
            r["ingested_at"] or datetime.min.replace(tzinfo=timezone.utc),
        ),
        reverse=True,
    )
    relevant = relevant[:10]

    lang_name = "Vietnamese" if language.startswith("vi") else "English"
    user_id = user.id
    await db.commit()

    if not relevant or not _ai_client:

        async def _empty_stream():
            yield f"data: {_json.dumps({'done': True, 'topic': topic})}\n\n"

        return StreamingResponse(_empty_stream(), media_type="text/event-stream")

    context_parts = []
    for item in relevant:
        snippet = (item.get("plaintext") or "")[:300]
        context_parts.append(
            f"[{item.get('title')}] (Source: {item.get('source_name')})\n{snippet}"
        )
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
