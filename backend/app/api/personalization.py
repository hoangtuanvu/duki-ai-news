from uuid import UUID
from collections import Counter
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func

from app.database import get_db
from app.api.deps import get_current_user
from app.models.user import User
from app.models.article import Article
from app.models.seen import UserArticleSeen
from app.models.source import Source
from app.models.chat import ChatMessage, ChatRole, ChatSession
from app.services import personalization_service
from app.schemas.personalization import (
    UserPreferenceResponse,
    UserPreferenceUpdate,
    DwellTimeReport,
    PersonalizationFeedbackRequest,
    OnboardingIntentRequest,
    OnboardingIntentResponse,
    SuggestedSourceItem,
    SuggestedSourcesResponse,
)
from app.services.ai_service import _chat_json

router = APIRouter()


_PURPOSE_CODE: dict[str, int] = {
    "daily_work": 1,
    "investing": 2,
    "research": 3,
    "learning": 2,
    "startup_ideas": 3,
}


def _encode_time_budget(minutes: int) -> int:
    # Compact 1..3 bucket so we can persist in topic_priorities (int-only map)
    # without introducing a DB migration in Task 3.
    if minutes <= 7:
        return 1
    if minutes <= 15:
        return 2
    return 3


@router.post("/onboarding-intent", response_model=OnboardingIntentResponse)
async def save_onboarding_intent(
    body: OnboardingIntentRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Persist interest-first onboarding selections for activation flow v1.

    Task 3 stores purpose/time-budget as compact codes in topic_priorities so
    we can ship the API contract without an immediate DB migration.
    """
    pref = await personalization_service.get_or_create_preferences(current_user.id, db)

    if body.interests:
        pref.preferred_topics = list(dict.fromkeys(body.interests))[:20]

    topic_priorities = dict(pref.topic_priorities or {})
    topic_priorities["__onboarding_purpose_code"] = _PURPOSE_CODE.get(body.purpose, 1)
    topic_priorities["__onboarding_time_budget_bucket"] = _encode_time_budget(
        body.time_budget_minutes
    )
    pref.topic_priorities = personalization_service.normalize_topic_priorities(
        topic_priorities
    )

    await db.commit()

    return OnboardingIntentResponse(
        saved=True,
        interests=pref.preferred_topics or [],
        purpose=body.purpose,
        time_budget_minutes=body.time_budget_minutes,
    )


@router.get("/preferences", response_model=UserPreferenceResponse)
async def get_preferences(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get current user's personalization preferences."""
    pref = await personalization_service.get_or_create_preferences(current_user.id, db)
    return UserPreferenceResponse(
        preferred_topics=pref.preferred_topics or [],
        blocked_topics=pref.blocked_topics or [],
        preferred_source_ids=[str(sid) for sid in (pref.preferred_source_ids or [])],
        blocked_source_ids=[str(sid) for sid in (pref.blocked_source_ids or [])],
        topic_priorities=personalization_service.normalize_topic_priorities(
            pref.topic_priorities or {}
        ),
        personalization_enabled=pref.personalization_enabled,
        min_trust_score=pref.min_trust_score or 0.0,
        prefer_streaming=pref.prefer_streaming or False,
        preferred_summary_language=pref.preferred_summary_language,
        font_size=pref.font_size or "medium",
        content_density=pref.content_density or "comfortable",
        feed_layout=pref.feed_layout or "card",
        auto_mark_read_seconds=pref.auto_mark_read_seconds or 0,
        summary_length_pref=pref.summary_length_pref or "standard",
        highlight_keywords=pref.highlight_keywords or [],
        daily_reading_goal=pref.daily_reading_goal or 0,
        email_digest_enabled=pref.email_digest_enabled
        if pref.email_digest_enabled is not None
        else True,
        email_digest_hour=pref.email_digest_hour
        if pref.email_digest_hour is not None
        else 7,
        email_breaking_news_enabled=pref.email_breaking_news_enabled or False,
        email_streak_alerts_enabled=pref.email_streak_alerts_enabled
        if pref.email_streak_alerts_enabled is not None
        else True,
        email_weekly_report_enabled=pref.email_weekly_report_enabled or False,
    )


@router.put("/preferences", response_model=UserPreferenceResponse)
async def update_preferences(
    body: UserPreferenceUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Update user's personalization preferences."""
    pref = await personalization_service.get_or_create_preferences(current_user.id, db)

    if body.preferred_topics is not None:
        pref.preferred_topics = body.preferred_topics
    if body.blocked_topics is not None:
        pref.blocked_topics = body.blocked_topics
    if body.preferred_source_ids is not None:
        pref.preferred_source_ids = [UUID(sid) for sid in body.preferred_source_ids]
    if body.blocked_source_ids is not None:
        pref.blocked_source_ids = [UUID(sid) for sid in body.blocked_source_ids]
    if body.topic_priorities is not None:
        pref.topic_priorities = personalization_service.normalize_topic_priorities(
            body.topic_priorities
        )
    if body.personalization_enabled is not None:
        pref.personalization_enabled = body.personalization_enabled
    if body.min_trust_score is not None:
        pref.min_trust_score = body.min_trust_score
    if body.prefer_streaming is not None:
        pref.prefer_streaming = body.prefer_streaming
    if body.preferred_summary_language is not None:
        pref.preferred_summary_language = body.preferred_summary_language
    if body.font_size is not None:
        pref.font_size = body.font_size
    if body.content_density is not None:
        pref.content_density = body.content_density
    if body.feed_layout is not None:
        pref.feed_layout = body.feed_layout
    if body.auto_mark_read_seconds is not None:
        pref.auto_mark_read_seconds = body.auto_mark_read_seconds
    if body.summary_length_pref is not None:
        pref.summary_length_pref = body.summary_length_pref
    if body.highlight_keywords is not None:
        pref.highlight_keywords = body.highlight_keywords[:20]
    if body.daily_reading_goal is not None:
        pref.daily_reading_goal = body.daily_reading_goal
    if body.email_digest_enabled is not None:
        pref.email_digest_enabled = body.email_digest_enabled
    if body.email_digest_hour is not None:
        pref.email_digest_hour = body.email_digest_hour
    if body.email_breaking_news_enabled is not None:
        pref.email_breaking_news_enabled = body.email_breaking_news_enabled
    if body.email_streak_alerts_enabled is not None:
        pref.email_streak_alerts_enabled = body.email_streak_alerts_enabled
    if body.email_weekly_report_enabled is not None:
        pref.email_weekly_report_enabled = body.email_weekly_report_enabled

    # Commit immediately so any subsequent request by the same client (e.g.
    # FeedPage loading preferences right after onboarding) sees the updated row.
    await db.commit()

    return UserPreferenceResponse(
        preferred_topics=pref.preferred_topics or [],
        blocked_topics=pref.blocked_topics or [],
        preferred_source_ids=[str(sid) for sid in (pref.preferred_source_ids or [])],
        blocked_source_ids=[str(sid) for sid in (pref.blocked_source_ids or [])],
        topic_priorities=personalization_service.normalize_topic_priorities(
            pref.topic_priorities or {}
        ),
        personalization_enabled=pref.personalization_enabled,
        min_trust_score=pref.min_trust_score or 0.0,
        prefer_streaming=pref.prefer_streaming or False,
        preferred_summary_language=pref.preferred_summary_language,
        font_size=pref.font_size or "medium",
        content_density=pref.content_density or "comfortable",
        feed_layout=pref.feed_layout or "card",
        auto_mark_read_seconds=pref.auto_mark_read_seconds or 0,
        summary_length_pref=pref.summary_length_pref or "standard",
        highlight_keywords=pref.highlight_keywords or [],
        daily_reading_goal=pref.daily_reading_goal or 0,
        email_digest_enabled=pref.email_digest_enabled
        if pref.email_digest_enabled is not None
        else True,
        email_digest_hour=pref.email_digest_hour
        if pref.email_digest_hour is not None
        else 7,
        email_breaking_news_enabled=pref.email_breaking_news_enabled or False,
        email_streak_alerts_enabled=pref.email_streak_alerts_enabled
        if pref.email_streak_alerts_enabled is not None
        else True,
        email_weekly_report_enabled=pref.email_weekly_report_enabled or False,
    )


@router.post("/dwell")
async def report_dwell_time(
    body: DwellTimeReport,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Report dwell time for an article and update interest profile."""
    article_id = UUID(body.article_id)

    # Update dwell_seconds on the seen record
    result = await db.execute(
        select(UserArticleSeen)
        .where(
            UserArticleSeen.user_id == current_user.id,
            UserArticleSeen.article_id == article_id,
        )
        .limit(1)
    )
    seen = result.scalar_one_or_none()
    if seen:
        seen.dwell_seconds = body.dwell_seconds

    # If user spent meaningful time (>10s), update interest profile
    if body.dwell_seconds >= 10:
        article_result = await db.execute(
            select(Article).where(Article.id == article_id)
        )
        article = article_result.scalar_one_or_none()
        if article:
            await personalization_service.update_interest_embedding(
                current_user.id, article, db
            )

    return {"status": "ok"}


@router.post("/feedback")
async def submit_personalization_feedback(
    body: PersonalizationFeedbackRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Capture explicit user feedback to improve future feed ranking and filtering."""
    try:
        article_id = UUID(body.article_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid article_id") from exc

    article_result = await db.execute(select(Article).where(Article.id == article_id))
    article = article_result.scalar_one_or_none()
    if not article:
        raise HTTPException(status_code=404, detail="Article not found")

    pref = await personalization_service.get_or_create_preferences(current_user.id, db)
    preferred_topics = list(pref.preferred_topics or [])
    blocked_topics = list(pref.blocked_topics or [])
    preferred_sources = list(pref.preferred_source_ids or [])
    blocked_sources = list(pref.blocked_source_ids or [])
    article_topics = list(article.topics or [])
    applied_changes: list[str] = []

    if body.action == "more_like_this":
        if article.source_id not in preferred_sources:
            preferred_sources.append(article.source_id)
            applied_changes.append("source_promoted")

        for topic in article_topics[:3]:
            if topic not in preferred_topics:
                preferred_topics.append(topic)
            if topic in blocked_topics:
                blocked_topics.remove(topic)
        if article_topics:
            applied_changes.append("topics_promoted")

        await personalization_service.update_interest_embedding(
            current_user.id, article, db
        )
        applied_changes.append("interest_embedding_updated")

    elif body.action == "less_like_this":
        for topic in article_topics[:3]:
            if topic not in blocked_topics:
                blocked_topics.append(topic)
            if topic in preferred_topics:
                preferred_topics.remove(topic)
        if article_topics:
            applied_changes.append("topics_blocked")

    elif body.action == "hide_source":
        if article.source_id not in blocked_sources:
            blocked_sources.append(article.source_id)
            applied_changes.append("source_hidden")
        if article.source_id in preferred_sources:
            preferred_sources.remove(article.source_id)

    pref.preferred_topics = preferred_topics[:200]
    pref.blocked_topics = blocked_topics[:200]
    pref.preferred_source_ids = preferred_sources[:500]
    pref.blocked_source_ids = blocked_sources[:500]
    await db.commit()

    return {
        "status": "ok",
        "action": body.action,
        "applied_changes": applied_changes,
    }


@router.get("/suggested-topics")
async def get_suggested_topics(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return topics the user reads often but hasn't explicitly followed.

    Works by combining topic frequencies from the last 60 days of seen articles
    plus user AI-agent questions, then filtering out topics already followed
    or blocked.
    """
    pref = await personalization_service.get_or_create_preferences(current_user.id, db)
    already_following = set(pref.preferred_topics or [])
    blocked = set(pref.blocked_topics or [])

    cutoff = datetime.now(timezone.utc) - timedelta(days=60)
    result = await db.execute(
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
    for (topics,) in result.all():
        if isinstance(topics, list):
            for t in topics:
                if t not in already_following and t not in blocked:
                    topic_counter[t] += 1

    # Use user questions as an additional interest signal.
    # This surfaces topics users ask about before reading many related articles.
    message_result = await db.execute(
        select(ChatMessage.content)
        .join(ChatSession, ChatSession.id == ChatMessage.session_id)
        .where(
            ChatSession.user_id == current_user.id,
            ChatMessage.role == ChatRole.USER,
            ChatMessage.created_at >= cutoff,
        )
        .order_by(ChatMessage.created_at.desc())
        .limit(200)
    )
    for (content,) in message_result.all():
        if not content:
            continue
        inferred = personalization_service.extract_topics_rule_based(content)
        for topic in inferred or []:
            if topic not in already_following and topic not in blocked:
                topic_counter[topic] += 2

    # Return top 10 implicit topics not yet followed, min 2 reads to surface
    suggestions = [
        {"topic": t, "read_count": c}
        for t, c in topic_counter.most_common(10)
        if c >= 2
    ]
    return {"suggestions": suggestions}


@router.get("/activity-summary")
async def get_activity_summary(
    days: int = 30,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return a summary of the user's recent reading activity.

    Includes: top topics read, total articles read, total dwell time,
    and preferred vs. blocked signal strength.
    """
    if days > 90:
        days = 90
    cutoff = datetime.now(timezone.utc) - timedelta(days=days)

    result = await db.execute(
        select(
            func.count(UserArticleSeen.id),
            func.sum(UserArticleSeen.dwell_seconds),
        ).where(
            UserArticleSeen.user_id == current_user.id,
            UserArticleSeen.seen_at >= cutoff,
        )
    )
    total_articles, total_dwell = result.one()
    total_articles = total_articles or 0
    total_dwell = int(total_dwell or 0)

    # Top topics
    topic_result = await db.execute(
        select(Article.topics)
        .join(UserArticleSeen, UserArticleSeen.article_id == Article.id)
        .where(
            UserArticleSeen.user_id == current_user.id,
            UserArticleSeen.seen_at >= cutoff,
            Article.topics.isnot(None),
        )
        .limit(300)
    )
    topic_counter: Counter = Counter()
    for (topics,) in topic_result.all():
        if isinstance(topics, list):
            for t in topics:
                topic_counter[t] += 1

    top_topics = [{"topic": t, "count": c} for t, c in topic_counter.most_common(8)]

    # Top sources read
    source_result = await db.execute(
        select(Source.id, Source.name, func.count(UserArticleSeen.id).label("count"))
        .join(Article, Article.source_id == Source.id)
        .join(UserArticleSeen, UserArticleSeen.article_id == Article.id)
        .where(
            UserArticleSeen.user_id == current_user.id,
            UserArticleSeen.seen_at >= cutoff,
        )
        .group_by(Source.id, Source.name)
        .order_by(func.count(UserArticleSeen.id).desc())
        .limit(5)
    )
    top_sources = [
        {"source_id": str(sid), "name": name, "count": count}
        for sid, name, count in source_result.all()
    ]

    pref = await personalization_service.get_or_create_preferences(current_user.id, db)

    return {
        "period_days": days,
        "total_articles_read": total_articles,
        "total_dwell_seconds": total_dwell,
        "top_topics": top_topics,
        "top_sources": top_sources,
        "following_count": len(pref.preferred_topics or []),
        "blocked_topics_count": len(pref.blocked_topics or []),
        "blocked_sources_count": len(pref.blocked_source_ids or []),
        "interest_profile_strength": min(1.0, (pref.embedding_sample_count or 0) / 50),
    }


@router.post("/analyze-profile")
async def analyze_interest_profile(
    lang: str = Query("en", pattern=r"^[a-z]{2}$"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """AI-powered interest profiler.

    Aggregates the user's reading history (last 90 days) and agent questions
    to compute a topic-distribution radar and suggest preference refinements.
    Returns data suitable for a radar/spider chart plus AI-written advice.
    """
    cutoff = datetime.now(timezone.utc) - timedelta(days=90)

    # --- 1. Collect topic signals from seen articles ----------------------
    topic_result = await db.execute(
        select(Article.topics, UserArticleSeen.dwell_seconds)
        .join(UserArticleSeen, UserArticleSeen.article_id == Article.id)
        .where(
            UserArticleSeen.user_id == current_user.id,
            UserArticleSeen.seen_at >= cutoff,
            Article.topics.isnot(None),
        )
        .limit(500)
    )
    topic_counter: Counter = Counter()
    for topics, dwell in topic_result.all():
        if not isinstance(topics, list):
            continue
        weight = 1 + min((dwell or 0) // 30, 3)  # dwell bonus: up to +3
        for t in topics:
            topic_counter[t] += weight

    # --- 2. Add question-based signals (2× weight) -----------------------
    msg_result = await db.execute(
        select(ChatMessage.content)
        .join(ChatSession, ChatSession.id == ChatMessage.session_id)
        .where(
            ChatSession.user_id == current_user.id,
            ChatMessage.role == ChatRole.USER,
            ChatMessage.created_at >= cutoff,
        )
        .order_by(ChatMessage.created_at.desc())
        .limit(200)
    )
    for (content,) in msg_result.all():
        if not content:
            continue
        inferred = personalization_service.extract_topics_rule_based(content)
        for t in inferred or []:
            topic_counter[t] += 2

    total_weight = sum(topic_counter.values()) or 1

    # Top 8 topics for the radar chart, expressed as percentages
    top8 = topic_counter.most_common(8)
    topic_distribution = [
        {"topic": t, "pct": round(w / total_weight * 100, 1)} for t, w in top8
    ]

    # --- 3. Load preferences to compute suggestion delta -----------------
    pref = await personalization_service.get_or_create_preferences(current_user.id, db)
    already_following = set(pref.preferred_topics or [])
    blocked = set(pref.blocked_topics or [])

    # Topics to ADD: read ≥3 times but not followed
    suggest_add = [
        t
        for t, w in topic_counter.most_common(15)
        if t not in already_following and t not in blocked and w >= 3
    ][:5]

    # Topics to REVIEW: followed but barely read (<2 weight in 90 days)
    suggest_remove = [t for t in already_following if topic_counter.get(t, 0) < 2][:3]

    # --- 4. AI-generated insight paragraph -------------------------------
    # Build a compact context string so GPT can write a short insight
    top_str = ", ".join(
        f"{t} ({d['pct']}%)"
        for t, d in zip(
            [x["topic"] for x in topic_distribution],
            topic_distribution,
        )
    )
    add_str = ", ".join(suggest_add) if suggest_add else "none"
    remove_str = ", ".join(suggest_remove) if suggest_remove else "none"

    lang_instruction = (
        "Write the insight in Vietnamese."
        if lang == "vi"
        else "Write the insight in English."
    )
    system_prompt = (
        "You are a friendly reading-interest analyst for a news app. "
        "Given a user's topic distribution, write 2–3 sentences (max 60 words) "
        "describing their reading personality and how to improve their feed. "
        "Be specific, positive, and actionable. "
        f"{lang_instruction} "
        'Reply with JSON: {"insight": "..."}.'
    )
    user_prompt = (
        f"Topic distribution: {top_str}. "
        f"Suggested new topics to follow: {add_str}. "
        f"Followed topics barely read recently: {remove_str}."
    )

    ai_result = await _chat_json(
        system_prompt, user_prompt, temperature=0.6, max_tokens=120
    )
    insight = (ai_result or {}).get("insight", "")

    return {
        "topic_distribution": topic_distribution,
        "suggest_add": suggest_add,
        "suggest_remove": suggest_remove,
        "insight": insight,
        "total_articles_analyzed": sum(1 for _ in topic_counter),
    }


@router.get("/smart-digest")
async def get_smart_digest(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return up to 5 personalized top picks for the day.

    Uses pgvector cosine similarity when the user has an interest embedding,
    falls back to preferred topics + trust score otherwise.
    """
    from sqlalchemy import desc, cast, literal, or_
    from sqlalchemy.dialects.postgresql import JSONB
    from app.models.article import ArticleStatus
    from app.api.articles import (
        _article_to_response,
        _build_recommendation_reasons,
        _get_visible_source_filter,
    )

    pref = await personalization_service.get_or_create_preferences(current_user.id, db)

    from app.services import seen_service

    seen_ids = await seen_service.get_seen_article_ids(current_user.id, db)

    source_filter = await _get_visible_source_filter(current_user, db)

    query = (
        select(Article, Source.name)
        .join(Source, Article.source_id == Source.id)
        .where(
            Article.is_deleted.is_(False),
            Article.status != ArticleStatus.REMOVED,
            source_filter,
        )
    )

    if pref.blocked_source_ids:
        query = query.where(Article.source_id.notin_(pref.blocked_source_ids))
    if pref.blocked_topics:
        for topic in pref.blocked_topics:
            query = query.where(
                or_(
                    Article.topics.is_(None),
                    ~Article.topics.op("@>")(cast(literal(f'["{topic}"]'), JSONB)),
                )
            )

    if seen_ids:
        query = query.where(Article.id.notin_(seen_ids))

    use_relevance = pref.personalization_enabled and pref.interest_embedding is not None
    if use_relevance:
        distance = Article.embedding.cosine_distance(pref.interest_embedding)
        query = query.where(Article.embedding.isnot(None))
        query = query.order_by(distance.asc())
    elif pref.preferred_topics and pref.personalization_enabled:
        topic_conditions = [
            Article.topics.op("@>")(cast(literal(f'["{t}"]'), JSONB))
            for t in pref.preferred_topics
        ]
        query = query.where(or_(Article.topics.is_(None), *topic_conditions))
        query = query.order_by(desc(Article.trust_score), desc(Article.ingested_at))
    else:
        query = query.order_by(desc(Article.trust_score), desc(Article.ingested_at))

    query = query.limit(5)
    result = await db.execute(query)
    rows = result.all()

    articles = [
        _article_to_response(
            article,
            source_name,
            article.metadata_.get("extractive_summary") if article.metadata_ else None,
            [],
            recommendation_reasons=_build_recommendation_reasons(
                article=article,
                user_pref=pref,
                effective_trust_min=pref.min_trust_score or 0.0,
                use_relevance=use_relevance,
            ),
        )
        for article, source_name in rows
    ]
    return {
        "articles": articles,
        "personalized": use_relevance or bool(pref.preferred_topics),
    }


@router.get("/usage")
async def get_ai_usage(
    current_user: User = Depends(get_current_user),
):
    """Get current user's AI usage info."""
    from app.services import usage_service

    return usage_service.get_usage_info(current_user)


@router.get("/reading-streak")
async def get_reading_streak(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return the user's reading streak stats with weekly activity."""
    from app.models.reading_streak import ReadingStreak

    result = await db.execute(
        select(ReadingStreak).where(ReadingStreak.user_id == current_user.id)
    )
    streak = result.scalar_one_or_none()

    current_streak = streak.current_streak if streak else 0
    longest_streak = streak.longest_streak if streak else 0
    total_articles_read = streak.total_articles_read if streak else 0

    # Weekly activity: articles read per day for current week (Mon-Sun)
    today = datetime.now(timezone.utc).date()
    # Monday of this week
    monday = today - timedelta(days=today.weekday())
    weekly = []
    for i in range(7):
        day = monday + timedelta(days=i)
        day_start = datetime.combine(day, datetime.min.time()).replace(
            tzinfo=timezone.utc
        )
        day_end = day_start + timedelta(days=1)
        count_result = await db.execute(
            select(func.count(UserArticleSeen.id)).where(
                UserArticleSeen.user_id == current_user.id,
                UserArticleSeen.seen_at >= day_start,
                UserArticleSeen.seen_at < day_end,
            )
        )
        weekly.append(count_result.scalar() or 0)

    # Articles today
    today_start = datetime.combine(today, datetime.min.time()).replace(
        tzinfo=timezone.utc
    )
    today_result = await db.execute(
        select(func.count(UserArticleSeen.id)).where(
            UserArticleSeen.user_id == current_user.id,
            UserArticleSeen.seen_at >= today_start,
        )
    )
    articles_today = today_result.scalar() or 0

    return {
        "current_streak": current_streak,
        "longest_streak": longest_streak,
        "articles_today": articles_today,
        "total_articles_read": total_articles_read,
        "weekly_activity": weekly,
    }


@router.get("/suggested-sources", response_model=SuggestedSourcesResponse)
async def get_suggested_sources(
    limit: int = 8,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Suggest news sources the user hasn't followed or read from, based on reading history.

    Algorithm (zero AI cost, Redis-cached 2 h per user):
    1. Derive user's top topics from the last 30 days of seen articles.
    2. Collect source IDs to exclude: followed + blocked + already-read-from.
    3. Score remaining active sources by (topic overlap count × health score).
    4. Return top `limit` matches with the matched topics as explanation.
    """
    import json
    from app.services.seen_service import get_redis

    limit = min(max(1, limit), 20)
    cache_key = f"suggested_sources:{current_user.id}:{limit}"

    # Try Redis cache first (graceful degradation on failure)
    try:
        r = await get_redis()
        cached = await r.get(cache_key)
        if cached:
            return SuggestedSourcesResponse(**json.loads(cached))
    except Exception:
        pass

    # 1. Load user preferences to collect already-followed / blocked source IDs
    pref = await personalization_service.get_or_create_preferences(current_user.id, db)
    excluded_ids: set = set()
    for sid in pref.preferred_source_ids or []:
        excluded_ids.add(sid)
    for sid in pref.blocked_source_ids or []:
        excluded_ids.add(sid)

    # 2. Derive top topics from the user's recent reading history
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

    if not topic_counter:
        return SuggestedSourcesResponse(suggestions=[], based_on_topics=[])

    top_topics = [t for t, _ in topic_counter.most_common(10)]
    top_topics_set = set(top_topics)

    # 3. Also exclude source IDs the user has already read articles from
    seen_sources_result = await db.execute(
        select(Article.source_id)
        .distinct()
        .join(UserArticleSeen, UserArticleSeen.article_id == Article.id)
        .where(UserArticleSeen.user_id == current_user.id)
    )
    for (sid,) in seen_sources_result.all():
        if sid is not None:
            excluded_ids.add(sid)

    # 4. Load recent articles from candidate sources (active, not excluded)
    candidate_query = (
        select(
            Article.source_id,
            Article.topics,
            Source.name,
            Source.url,
            Source.health_score,
        )
        .join(Source, Source.id == Article.source_id)
        .where(
            Source.is_active.is_(True),
            Article.is_deleted.is_(False),
            Article.topics.isnot(None),
            Article.published_at >= cutoff,
        )
        .limit(3000)
    )
    if excluded_ids:
        candidate_query = candidate_query.where(Article.source_id.notin_(excluded_ids))

    candidate_result = await db.execute(candidate_query)

    # 5. Score sources by topic overlap (pure Python aggregation, zero extra DB cost)
    source_data: dict = {}
    for source_id, topics, name, url, health_score in candidate_result.all():
        if not isinstance(topics, list):
            continue
        matched = [t for t in topics if t in top_topics_set]
        if not matched:
            continue
        sid = str(source_id)
        if sid not in source_data:
            source_data[sid] = {
                "id": sid,
                "name": name,
                "url": url,
                "health_score": health_score,
                "article_count": 0,
                "matched_topics": set(),
            }
        source_data[sid]["article_count"] += 1
        source_data[sid]["matched_topics"].update(matched)

    scored = sorted(
        source_data.values(),
        key=lambda s: s["article_count"] * (s["health_score"] or 0.5),
        reverse=True,
    )

    suggestions = [
        SuggestedSourceItem(
            id=s["id"],
            name=s["name"],
            url=s["url"],
            health_score=s["health_score"],
            article_count=s["article_count"],
            matched_topics=sorted(s["matched_topics"]),
        )
        for s in scored
        if s["article_count"] >= 2
    ][:limit]

    response = SuggestedSourcesResponse(
        suggestions=suggestions,
        based_on_topics=top_topics[:5],
    )

    # Cache result for 2 hours
    try:
        r = await get_redis()
        await r.set(cache_key, json.dumps(response.model_dump()), ex=7200)
    except Exception:
        pass

    return response
