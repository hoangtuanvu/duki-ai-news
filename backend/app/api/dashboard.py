"""Dashboard API — user-facing analytics for trends and AI agent usage."""

from datetime import datetime, timezone, timedelta
from collections import Counter
from fastapi import APIRouter, Depends
from sqlalchemy import select, func, desc, case
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.database import get_db
from app.models.article import Article, ArticleStatus
from app.models.chat import ChatSession, ChatMessage, ChatRole
from app.models.trend import Trend
from app.models.seen import UserArticleSeen
from app.models.user import User

router = APIRouter()


@router.get("/stats")
async def dashboard_stats(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get personalized dashboard stats for the current user."""
    user_id = current_user.id
    now = datetime.now(timezone.utc)
    week_ago = now - timedelta(days=7)
    month_ago = now - timedelta(days=30)

    # -- User's reading stats --
    total_read = (
        await db.execute(
            select(func.count(UserArticleSeen.id)).where(
                UserArticleSeen.user_id == user_id
            )
        )
    ).scalar() or 0

    read_this_week = (
        await db.execute(
            select(func.count(UserArticleSeen.id)).where(
                UserArticleSeen.user_id == user_id,
                UserArticleSeen.seen_at >= week_ago,
            )
        )
    ).scalar() or 0

    read_this_month = (
        await db.execute(
            select(func.count(UserArticleSeen.id)).where(
                UserArticleSeen.user_id == user_id,
                UserArticleSeen.seen_at >= month_ago,
            )
        )
    ).scalar() or 0

    # -- Agent usage stats --
    total_conversations = (
        await db.execute(
            select(func.count(ChatSession.id)).where(ChatSession.user_id == user_id)
        )
    ).scalar() or 0

    total_messages = (
        await db.execute(
            select(func.count(ChatMessage.id))
            .join(ChatSession, ChatMessage.session_id == ChatSession.id)
            .where(
                ChatSession.user_id == user_id,
                ChatMessage.role == ChatRole.USER,
            )
        )
    ).scalar() or 0

    # -- Skill usage breakdown --
    skill_q = (
        select(ChatMessage.skill_used, func.count(ChatMessage.id))
        .join(ChatSession, ChatMessage.session_id == ChatSession.id)
        .where(
            ChatSession.user_id == user_id,
            ChatMessage.role == ChatRole.ASSISTANT,
            ChatMessage.skill_used.isnot(None),
        )
        .group_by(ChatMessage.skill_used)
        .order_by(desc(func.count(ChatMessage.id)))
    )
    skill_result = await db.execute(skill_q)
    skill_usage = [{"skill": row[0], "count": row[1]} for row in skill_result.all()]

    # -- Reading activity (last 7 days, per day) --
    activity_q = (
        select(
            func.date_trunc("day", UserArticleSeen.seen_at).label("day"),
            func.count(UserArticleSeen.id),
        )
        .where(
            UserArticleSeen.user_id == user_id,
            UserArticleSeen.seen_at >= week_ago,
        )
        .group_by("day")
        .order_by("day")
    )
    activity_result = await db.execute(activity_q)
    reading_activity = [
        {"date": row[0].strftime("%Y-%m-%d"), "count": row[1]}
        for row in activity_result.all()
    ]

    # -- Top topics user read (last 30 days) --
    topic_q = (
        select(Article.topics)
        .join(UserArticleSeen, UserArticleSeen.article_id == Article.id)
        .where(
            UserArticleSeen.user_id == user_id,
            UserArticleSeen.seen_at >= month_ago,
        )
    )
    topic_result = await db.execute(topic_q)
    tc: Counter = Counter()
    for (topics,) in topic_result.all():
        if topics:
            for t in topics:
                tc[t] += 1
    top_topics = [{"topic": t, "count": c} for t, c in tc.most_common(10)]

    # -- Trending topics (global, top 10) --
    trend_q = select(Trend).order_by(desc(Trend.score)).limit(10)
    trend_result = await db.execute(trend_q)
    trends_data = trend_result.scalars().all()

    trending_topics = []
    if trends_data:
        trending_topics = [
            {
                "topic": t.topic,
                "score": round(t.score, 1),
                "article_count": t.article_count,
            }
            for t in trends_data
        ]
    else:
        # Fallback: compute from recent articles
        since = now - timedelta(days=7)
        aq = (
            select(Article.topics)
            .where(
                Article.is_deleted == False,
                Article.status == ArticleStatus.READY,
                Article.ingested_at >= since,
            )
            .limit(200)
        )
        aresult = await db.execute(aq)
        ftc: Counter = Counter()
        for (topics,) in aresult.all():
            if topics:
                for t in topics:
                    ftc[t] += 1
        trending_topics = [
            {"topic": t, "score": float(c), "article_count": c}
            for t, c in ftc.most_common(10)
        ]

    # -- Agent activity (last 7 days, per day) --
    agent_activity_q = (
        select(
            func.date_trunc("day", ChatMessage.created_at).label("day"),
            func.count(ChatMessage.id),
        )
        .join(ChatSession, ChatMessage.session_id == ChatSession.id)
        .where(
            ChatSession.user_id == user_id,
            ChatMessage.role == ChatRole.USER,
            ChatMessage.created_at >= week_ago,
        )
        .group_by("day")
        .order_by("day")
    )
    agent_activity_result = await db.execute(agent_activity_q)
    agent_activity = [
        {"date": row[0].strftime("%Y-%m-%d"), "count": row[1]}
        for row in agent_activity_result.all()
    ]

    return {
        "reading": {
            "total_read": total_read,
            "read_this_week": read_this_week,
            "read_this_month": read_this_month,
            "activity": reading_activity,
            "top_topics": top_topics,
        },
        "agent": {
            "total_conversations": total_conversations,
            "total_messages": total_messages,
            "skill_usage": skill_usage,
            "activity": agent_activity,
        },
        "trends": trending_topics,
        "credits_remaining": current_user.credits_balance,
    }
