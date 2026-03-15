"""Agent service — multi-turn chatbot with pluggable skills.

Skills:
  - summarize: Summarise recent news on a topic
  - research: Answer questions using article knowledge base
  - discover: Suggest new topics based on reading history
  - trends: Detect and explain trending topics
  - general: Free-form conversation about news
"""

import json
import logging
import re
from datetime import datetime, timezone, timedelta
from typing import Optional, AsyncIterator
from collections import Counter

from openai import AsyncOpenAI
from sqlalchemy import select, func, desc, or_
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.article import Article, ArticleStatus
from app.models.chat import ChatSession, ChatMessage, ChatRole
from app.models.trend import Trend
from app.models.source import Source
from app.models.subscription import UserSourceSubscription
from app.services.ai_service import LANGUAGE_NAMES

logger = logging.getLogger(__name__)


def _build_ref(a: Article, source_map: dict | None = None) -> dict:
    """Build an enriched reference dict for an article."""
    thumb = None
    if a.metadata_:
        thumb = a.metadata_.get("thumbnail_url")
    ref: dict = {"id": str(a.id), "title": a.title, "url": a.url}
    if thumb:
        ref["thumbnail_url"] = thumb
    if a.published_at:
        ref["published_at"] = a.published_at.isoformat()
    if source_map and a.source_id in source_map:
        ref["source_name"] = source_map[a.source_id]
    return ref


async def _get_source_map(articles: list[Article], db: AsyncSession) -> dict:
    """Fetch source names for a list of articles."""
    source_ids = list({a.source_id for a in articles if a.source_id})
    if not source_ids:
        return {}
    result = await db.execute(
        select(Source.id, Source.name).where(Source.id.in_(source_ids))
    )
    return {row.id: row.name for row in result.all()}


async def _get_source_filter_for_user(user_id, db: AsyncSession):
    """Build source-visibility filter for a given user_id.

    Includes: global (user_id=None) + user-owned + subscribed sources.
    """
    sub_result = await db.execute(
        select(UserSourceSubscription.source_id).where(
            UserSourceSubscription.user_id == user_id
        )
    )
    subscribed_ids = [row[0] for row in sub_result.all()]
    conditions = [
        Source.user_id == None,  # global sources
        Source.user_id == user_id,  # user-owned sources
    ]
    if subscribed_ids:
        conditions.append(Source.id.in_(subscribed_ids))
    return or_(*conditions)


def _keyword_matches_topic(topic: str, article: Article) -> bool:
    """
    Return True if the article is likely about the given topic.

    Uses word-boundary regex for short abbreviations (≤4 chars, e.g. "AI", "ML",
    "UK") to avoid false matches like "email" → "ai", "available" → "ai".
    For longer terms, simple substring matching is fine.
    """
    topic_lower = topic.lower()
    if len(topic_lower) <= 4:
        pattern = re.compile(r"\b" + re.escape(topic_lower) + r"\b", re.IGNORECASE)
        if article.title and pattern.search(article.title):
            return True
        if article.topics and any(pattern.search(str(t)) for t in article.topics):
            return True
    else:
        if article.title and topic_lower in article.title.lower():
            return True
        if article.topics and any(
            topic_lower in str(t).lower() for t in article.topics
        ):
            return True
    return False


async def _find_relevant_articles_for_topic(
    topic: str,
    db: AsyncSession,
    *,
    limit: int = 15,
    days: int = 7,
    source_filter=None,
) -> list[Article]:
    """
    Find articles related to *topic* ordered by relevance.

    Strategy (in order):
    1. pgvector cosine-distance semantic search — most accurate, especially for
       ambiguous short terms like "AI" that break substring matching.
    2. Improved keyword matching with word-boundary regex (no fallback to
       unrelated articles when nothing is found).

    ``source_filter`` should be the result of ``_get_source_filter_for_user``.
    When provided the query is joined against Source to restrict results to
    sources visible to the requesting user, preventing 404s on navigation.
    """
    since = datetime.now(timezone.utc) - timedelta(days=days)

    # 1. Semantic search via pgvector
    try:
        from app.services.ai_service import embed

        embedding = await embed(f"news about: {topic}")
        if embedding is not None:
            q = (
                select(Article)
                .where(
                    Article.is_deleted == False,
                    Article.status == ArticleStatus.READY,
                    Article.ingested_at >= since,
                    Article.embedding.isnot(None),
                )
                .order_by(Article.embedding.cosine_distance(embedding))
                .limit(limit)
            )
            if source_filter is not None:
                q = q.join(Source, Article.source_id == Source.id).where(source_filter)
            result = await db.execute(q)
            articles = list(result.scalars().all())
            if articles:
                return articles
    except Exception as exc:
        logger.warning("Semantic article search failed for '%s': %s", topic, exc)

    # 2. Keyword fallback — improved matching, no unsafe catch-all fallback
    q = (
        select(Article)
        .where(
            Article.is_deleted == False,
            Article.status == ArticleStatus.READY,
            Article.ingested_at >= since,
        )
        .order_by(desc(Article.ingested_at))
        .limit(300)
    )
    if source_filter is not None:
        q = q.join(Source, Article.source_id == Source.id).where(source_filter)
    result = await db.execute(q)
    all_articles = list(result.scalars().all())
    matched = [a for a in all_articles if _keyword_matches_topic(topic, a)]
    return matched[:limit]


client = (
    AsyncOpenAI(api_key=settings.OPENAI_API_KEY) if settings.OPENAI_API_KEY else None
)

SKILL_DESCRIPTIONS = {
    "summarize": "Summarise recent news on a topic",
    "research": "Answer questions using the article knowledge base",
    "discover": "Suggest new topics & sources based on reading patterns",
    "trends": "Detect and explain trending topics",
    "newsforge": "Write or compose a news article / editorial draft",
    "briefing": "Generate a comprehensive personalized daily news briefing",
    "general": "General news assistant conversation",
}

# ── Router: classify user intent into a skill ────────────────────────

ROUTER_SYSTEM = """You are a skill router for a news AI assistant. Given the user message, classify the intent into exactly one skill.
Available skills:
- summarize: User wants a summary or overview of news on a SPECIFIC topic and/or timeframe (e.g. "What happened with AI this week?", "Summarise tech news", "Điều gì đã xảy ra với X tuần này?")
- research: User asks a specific question, wants to learn about a topic, or seeks detailed analysis with sources. Includes HOW-TO questions, learning requests, explainers, and deep-dives (e.g. "Why is Nvidia stock rising?", "How does the new EU AI Act affect startups?", "How can I learn AI in 30 days?", "Explain quantum computing", "Làm sao để học AI?")
- discover: User EXPLICITLY wants personalized topic or source recommendations based on their reading history and interests — they want to explore what the platform can show them (e.g. "Suggest new topics for me", "What should I read based on my interests?", "Recommend sources", "Gợi ý chủ đề cho tôi"). NOT for learning/how-to questions.
- trends: User asks ONLY about what topics are currently trending or popular in GENERAL, without specifying a particular topic (e.g. "What's trending?", "What are the hot topics?", "Xu hướng nào đang nổi bật?")
- newsforge: User wants to WRITE, COMPOSE, or DRAFT a news article or editorial piece (e.g. "Write an article about...", "Draft a news story on...", "Compose an editorial about...", "Viết bài về...")
- briefing: User wants a comprehensive overview of today's news — a morning digest, daily briefing, or "what should I know today" (e.g. "Give me a briefing", "What's new today?", "Morning digest", "What should I read today?", "Điểm tin buổi sáng", "Tóm tắt tin hôm nay")
- general: Anything else (greetings, meta-questions, preferences, follow-up in ongoing conversation)

IMPORTANT CLASSIFICATION RULES:
1. If the user asks "what happened with <topic>?" or "tell me about <topic> this week", that is "summarize" NOT "trends".
2. "trends" is ONLY for questions about overall popularity rankings without a specific topic focus.
3. "newsforge" is ONLY when the user explicitly wants to create/write/compose an article or editorial draft.
4. "briefing" is for comprehensive daily overview requests, NOT for specific topic summaries.
5. "discover" is ONLY when the user explicitly asks for personalized recommendations from the platform. Questions like "How can I learn X?" or "What is X?" are "research", NOT "discover".
6. Learning questions ("How can I learn...", "How to...", "Explain...", "What is...") are always "research".

Return JSON: {"skill": "<skill_name>", "topic": "<extracted topic or null>"}"""


async def _route_skill(message: str) -> tuple[str, Optional[str]]:
    """Classify user message into a skill + optional topic."""
    if not client:
        return "general", None
    try:
        resp = await client.chat.completions.create(
            model=settings.OPENAI_MODEL,
            messages=[
                {"role": "system", "content": ROUTER_SYSTEM},
                {"role": "user", "content": message},
            ],
            temperature=0.0,
            max_tokens=100,
            response_format={"type": "json_object"},
        )
        data = json.loads(resp.choices[0].message.content or "{}")
        skill = data.get("skill", "general")
        if skill not in SKILL_DESCRIPTIONS:
            skill = "general"
        return skill, data.get("topic")
    except Exception as e:
        logger.warning("Skill router error: %s", e)
        return "general", None


# ── Skill implementations ────────────────────────────────────────────


async def _skill_summarize(
    topic: Optional[str], db: AsyncSession, language: str = "en", user_id=None
) -> tuple[str, list[dict]]:
    """Summarise recent articles matching a topic."""
    source_filter = await _get_source_filter_for_user(user_id, db) if user_id else None
    if topic:
        articles = await _find_relevant_articles_for_topic(
            topic, db, limit=15, days=7, source_filter=source_filter
        )
    else:
        # No topic — use the 15 most recent articles
        since = datetime.now(timezone.utc) - timedelta(days=7)
        q = (
            select(Article)
            .where(
                Article.is_deleted == False,
                Article.status == ArticleStatus.READY,
                Article.ingested_at >= since,
            )
            .order_by(desc(Article.ingested_at))
            .limit(15)
        )
        if source_filter is not None:
            q = q.join(Source, Article.source_id == Source.id).where(source_filter)
        result = await db.execute(q)
        articles = list(result.scalars().all())

    if not articles:
        return (
            f"No recent articles found on '{topic or 'any topic'}' in the last 7 days.",
            [],
        )

    # Build context for LLM
    source_map = await _get_source_map(articles, db)
    refs = []
    context_parts = []
    for a in articles:
        snippet = (a.plaintext or "")[:300]
        context_parts.append(f"[{a.title}] ({a.url})\n{snippet}")
        refs.append(_build_ref(a, source_map))

    context = "\n---\n".join(context_parts)
    lang_name = LANGUAGE_NAMES.get(language, language)

    if not client:
        return "AI service unavailable.", refs

    try:
        resp = await client.chat.completions.create(
            model=settings.OPENAI_MODEL,
            messages=[
                {
                    "role": "system",
                    "content": (
                        f"You are a news summarisation assistant. Summarise the key developments from the articles below. "
                        f"Group related stories. Use **bold** for key facts. Use bullet points for clarity. Avoid Markdown tables — use bullet lists instead. "
                        f"You MUST respond entirely in {lang_name}."
                    ),
                },
                {
                    "role": "user",
                    "content": f"Topic: {topic or 'Latest news'}\n\nARTICLES:\n{context}",
                },
            ],
            temperature=0.3,
            max_tokens=1200,
        )
        return resp.choices[0].message.content or "Could not generate summary.", refs
    except Exception as e:
        logger.warning("Summarize skill error: %s", e)
        return "Error generating summary.", refs


async def _skill_research(
    question: str,
    topic: Optional[str],
    db: AsyncSession,
    language: str = "en",
    user_id=None,
) -> tuple[str, list[dict]]:
    """Answer a factual question using the article knowledge base."""
    source_filter = await _get_source_filter_for_user(user_id, db) if user_id else None
    search_term = topic or question
    # Use semantic + improved keyword search (30-day window for research)
    relevant = await _find_relevant_articles_for_topic(
        search_term, db, limit=10, days=30, source_filter=source_filter
    )

    if not relevant:
        return (
            f"I couldn't find relevant articles in the knowledge base to answer your question about '{search_term}'. "
            "Try rephrasing or asking about a topic that has been recently covered.",
            [],
        )

    source_map = await _get_source_map(relevant, db)
    refs = []
    context_parts = []
    for a in relevant:
        snippet = (a.plaintext or "")[:500]
        context_parts.append(f"[{a.title}] ({a.url})\n{snippet}")
        refs.append(_build_ref(a, source_map))

    context = "\n---\n".join(context_parts)
    lang_name = LANGUAGE_NAMES.get(language, language)

    if not client:
        return "AI service unavailable.", refs

    try:
        resp = await client.chat.completions.create(
            model=settings.OPENAI_MODEL,
            messages=[
                {
                    "role": "system",
                    "content": (
                        "You are a research assistant for a news platform. Answer the user's question based ONLY on the article context provided. "
                        "Cite sources inline using [Article Title](url). If the information is insufficient, say so clearly. "
                        f"Use **bold** for key facts. Use bullet lists and bold headings for structure. Avoid Markdown tables. Respond entirely in {lang_name}."
                    ),
                },
                {
                    "role": "user",
                    "content": f"QUESTION: {question}\n\nARTICLES:\n{context}",
                },
            ],
            temperature=0.2,
            max_tokens=1200,
        )
        return resp.choices[0].message.content or "Could not find an answer.", refs
    except Exception as e:
        logger.warning("Research skill error: %s", e)
        return "Error researching your question.", refs


async def _skill_discover(
    user_id, db: AsyncSession, language: str = "en"
) -> tuple[str, list[dict]]:
    """Suggest new topics based on the user's recent reading patterns."""
    from app.models.seen import UserArticleSeen

    since = datetime.now(timezone.utc) - timedelta(days=30)
    q = (
        select(Article.topics)
        .join(UserArticleSeen, UserArticleSeen.article_id == Article.id)
        .where(
            UserArticleSeen.user_id == user_id,
            UserArticleSeen.seen_at >= since,
        )
    )
    result = await db.execute(q)
    rows = result.scalars().all()

    topic_counts: Counter = Counter()
    for topics in rows:
        if topics:
            for t in topics:
                topic_counts[t] += 1

    top_topics = [t for t, _ in topic_counts.most_common(10)]
    lang_name = LANGUAGE_NAMES.get(language, language)

    if not top_topics:
        return (
            "I don't have enough reading history to make recommendations yet. Try reading a few articles first!",
            [],
        )

    if not client:
        return f"Based on your reading: {', '.join(top_topics)}", []

    try:
        resp = await client.chat.completions.create(
            model=settings.OPENAI_MODEL,
            messages=[
                {
                    "role": "system",
                    "content": (
                        "You are a topic discovery assistant. Based on the user's reading interests, suggest 5-8 NEW related topics "
                        "they might enjoy. For each suggestion, explain briefly why it connects to their interests. "
                        f"Use bullet lists and bold headings for structure. Avoid Markdown tables. Respond entirely in {lang_name}."
                    ),
                },
                {
                    "role": "user",
                    "content": f"My top reading topics: {', '.join(top_topics)}",
                },
            ],
            temperature=0.7,
            max_tokens=1200,
        )
        return resp.choices[0].message.content or "No suggestions available.", []
    except Exception as e:
        logger.warning("Discover skill error: %s", e)
        return "Error generating topic suggestions.", []


async def _skill_trends(
    db: AsyncSession, language: str = "en", user_id=None
) -> tuple[str, list[dict]]:
    """Detect and present current trending topics."""
    source_filter = await _get_source_filter_for_user(user_id, db) if user_id else None
    # Compute trends from recent articles
    since = datetime.now(timezone.utc) - timedelta(days=3)
    q = (
        select(Article.topics, Article.title, Article.id, Article.url)
        .where(
            Article.is_deleted == False,
            Article.status == ArticleStatus.READY,
            Article.ingested_at >= since,
        )
        .order_by(desc(Article.ingested_at))
        .limit(200)
    )
    if source_filter is not None:
        q = q.join(Source, Article.source_id == Source.id).where(source_filter)
    result = await db.execute(q)
    rows = result.all()

    topic_counts: Counter = Counter()
    topic_articles: dict[str, list[dict]] = {}
    for topics, title, aid, url in rows:
        if topics:
            for t in topics:
                topic_counts[t] += 1
                if t not in topic_articles:
                    topic_articles[t] = []
                if len(topic_articles[t]) < 3:
                    topic_articles[t].append(
                        {"id": str(aid), "title": title, "url": url}
                    )

    trending = topic_counts.most_common(10)
    if not trending:
        return "No trending topics detected in the last 3 days.", []

    refs = []
    trend_text_parts = []
    for topic, count in trending:
        examples = topic_articles.get(topic, [])
        refs.extend(examples)
        titles = ", ".join(e["title"] or "Untitled" for e in examples[:2])
        trend_text_parts.append(f"- **{topic}** ({count} articles) — e.g. {titles}")

    lang_name = LANGUAGE_NAMES.get(language, language)

    if not client:
        return "**Trending Topics (last 3 days):**\n\n" + "\n".join(
            trend_text_parts
        ), refs

    try:
        resp = await client.chat.completions.create(
            model=settings.OPENAI_MODEL,
            messages=[
                {
                    "role": "system",
                    "content": (
                        "You are a trend analyst. Present the trending news topics in an engaging, informative way. "
                        "For each trend, explain why it's significant and what's driving the interest. "
                        f"Use **bold** headings and bullet points for structure. Avoid Markdown tables. Respond entirely in {lang_name}."
                    ),
                },
                {
                    "role": "user",
                    "content": f"Trending topics:\n" + "\n".join(trend_text_parts),
                },
            ],
            temperature=0.4,
            max_tokens=1200,
        )
        return resp.choices[0].message.content or "\n".join(trend_text_parts), refs
    except Exception as e:
        logger.warning("Trends skill error: %s", e)
        return "**Trending Topics:**\n\n" + "\n".join(trend_text_parts), refs


async def _skill_newsforge(
    message: str,
    topic: Optional[str],
    db: AsyncSession,
    language: str = "en",
    user_id=None,
) -> tuple[str, list[dict]]:
    """Generate a news article draft based on the user's request."""
    source_filter = await _get_source_filter_for_user(user_id, db) if user_id else None
    search_term = topic or message
    # Use semantic + keyword search over the last 14 days
    articles = await _find_relevant_articles_for_topic(
        search_term, db, limit=8, days=14, source_filter=source_filter
    )
    if not articles:
        # Broader fallback: most recent articles when topic has no matches
        since = datetime.now(timezone.utc) - timedelta(days=14)
        q = (
            select(Article)
            .where(
                Article.is_deleted == False,
                Article.status == ArticleStatus.READY,
                Article.ingested_at >= since,
            )
            .order_by(desc(Article.ingested_at))
            .limit(5)
        )
        if source_filter is not None:
            q = q.join(Source, Article.source_id == Source.id).where(source_filter)
        result = await db.execute(q)
        articles = list(result.scalars().all())

    source_map = await _get_source_map(articles, db)
    refs = []
    context_parts = []
    for a in articles:
        snippet = (a.plaintext or "")[:400]
        context_parts.append(f"[{a.title}] ({a.url})\n{snippet}")
        refs.append(_build_ref(a, source_map))

    context = "\n---\n".join(context_parts)
    lang_name = LANGUAGE_NAMES.get(language, language)

    if not client:
        return "AI service unavailable.", refs

    try:
        resp = await client.chat.completions.create(
            model=settings.OPENAI_MODEL,
            messages=[
                {
                    "role": "system",
                    "content": (
                        "You are a professional news writer. Write a well-structured news article or editorial draft "
                        "based on the user's request and the source articles provided. "
                        "Structure: 1) Compelling headline prefixed with '# ', 2) Lead paragraph, "
                        "3) Well-organized body with subheadings, 4) Brief conclusion. "
                        "Use **bold** for key facts. Cite sources inline where relevant. "
                        f"Write entirely in {lang_name}. "
                        "End with a separator line '---' and a note: '*Draft generated by NewsForge AI — open in NewsForge editor to refine.*'"
                    ),
                },
                {
                    "role": "user",
                    "content": f"ARTICLE REQUEST: {message}\n\nSOURCE ARTICLES:\n{context}",
                },
            ],
            temperature=0.5,
            max_tokens=1200,
        )
        draft = resp.choices[0].message.content or "Could not generate article draft."
        return draft, refs
    except Exception as e:
        logger.warning("NewsForge skill error: %s", e)
        return "Error generating article draft.", refs


async def _skill_briefing(
    user_id, db: AsyncSession, language: str = "en"
) -> tuple[str, list[dict]]:
    """Generate a comprehensive personalized daily news briefing."""
    from app.models.seen import UserArticleSeen

    since = datetime.now(timezone.utc) - timedelta(hours=24)
    source_filter = await _get_source_filter_for_user(user_id, db)

    # Determine preferred topics from recent reading history
    rec_q = (
        select(Article.topics)
        .join(UserArticleSeen, UserArticleSeen.article_id == Article.id)
        .where(
            UserArticleSeen.user_id == user_id,
            UserArticleSeen.seen_at >= datetime.now(timezone.utc) - timedelta(days=30),
        )
    )
    rec_res = await db.execute(rec_q)
    tc: Counter = Counter()
    for topics in rec_res.scalars().all():
        if topics:
            for t in topics:
                tc[t] += 1
    preferred: set = {t for t, _ in tc.most_common(5)}

    aq = (
        select(Article)
        .join(Source, Article.source_id == Source.id)
        .where(
            Article.is_deleted == False,
            Article.status == ArticleStatus.READY,
            Article.ingested_at >= since,
            source_filter,
        )
        .order_by(desc(Article.trust_score), desc(Article.ingested_at))
        .limit(50)
    )
    aresult = await db.execute(aq)
    all_arts = aresult.scalars().all()

    def _score(a):
        return sum(1 for t in (a.topics or []) if t in preferred) * 10 + (
            a.trust_score or 0
        )

    top_arts = sorted(all_arts, key=_score, reverse=True)[:20]
    if not top_arts:
        return "No new articles found in the last 24 hours. Check back later!", []

    source_map = await _get_source_map(top_arts, db)
    refs: list[dict] = []
    context_parts = []
    for a in top_arts:
        snippet = (a.plaintext or "")[:200]
        topics_str = ", ".join(a.topics[:3]) if a.topics else "General"
        context_parts.append(f"[{a.title}] ({a.url}) [{topics_str}]\n{snippet}")
        refs.append(_build_ref(a, source_map))

    context = "\n---\n".join(context_parts)
    lang_name = LANGUAGE_NAMES.get(language, language)

    if not client:
        return "AI service unavailable.", refs

    try:
        resp = await client.chat.completions.create(
            model=settings.OPENAI_MODEL,
            messages=[
                {
                    "role": "system",
                    "content": (
                        "You are a professional news editor creating a structured daily briefing. "
                        "Organize the provided articles into: "
                        "1) **Today's Overview** — 1–2 sentence summary of the news landscape, "
                        "2) **Must-Read Stories** — top 3–5 stories with one-sentence explanations, "
                        "3) **By Topic** — notable developments grouped by category. "
                        "Use **bold** for story titles and key facts. Be concise and actionable. "
                        f"Respond entirely in {lang_name}."
                    ),
                },
                {"role": "user", "content": f"Today's articles:\n{context}"},
            ],
            temperature=0.4,
            max_tokens=1200,
        )
        return resp.choices[0].message.content or "Could not generate briefing.", refs
    except Exception as e:
        logger.warning("Briefing skill error: %s", e)
        return "Error generating briefing.", refs


async def _skill_general(
    message: str, history: list[dict], language: str = "en"
) -> tuple[str, list[dict]]:
    """General conversational response."""
    lang_name = LANGUAGE_NAMES.get(language, language)

    if not client:
        return "AI service is unavailable. Please configure your OpenAI API key.", []

    messages = [
        {
            "role": "system",
            "content": (
                "You are DukiNews AI Assistant — a helpful, concise news companion. "
                "You help users discover, understand, and explore news. "
                "You can summarise news, answer research questions, suggest topics, and identify trends. "
                "If the user asks to do something specific, suggest which skill they could use. "
                f"Keep responses concise and informative. Respond in {lang_name}."
            ),
        },
    ]
    # Add recent history for context (last 10 messages)
    for h in history[-10:]:
        messages.append({"role": h["role"], "content": h["content"]})
    messages.append({"role": "user", "content": message})

    try:
        resp = await client.chat.completions.create(
            model=settings.OPENAI_MODEL,
            messages=messages,
            temperature=0.5,
            max_tokens=1200,
        )
        return resp.choices[
            0
        ].message.content or "I'm not sure how to help with that.", []
    except Exception as e:
        logger.warning("General skill error: %s", e)
        return "Sorry, I encountered an error. Please try again.", []


# ── Main chat handler ────────────────────────────────────────────────


async def chat(
    session_id,
    user_id,
    message: str,
    db: AsyncSession,
    language: str = "en",
) -> dict:
    """Process a user message: route to skill, execute, persist, return response."""
    import uuid as _uuid

    # Get or create session
    if session_id:
        result = await db.execute(
            select(ChatSession).where(
                ChatSession.id == session_id,
                ChatSession.user_id == user_id,
            )
        )
        session = result.scalar_one_or_none()
        if not session:
            raise ValueError("Chat session not found")
    else:
        session = ChatSession(user_id=user_id)
        db.add(session)
        await db.flush()

    # Save user message
    user_msg = ChatMessage(
        session_id=session.id,
        role=ChatRole.USER,
        content=message,
    )
    db.add(user_msg)

    # Route to skill
    skill, topic = await _route_skill(message)

    # Fetch conversation history for context
    history_q = (
        select(ChatMessage)
        .where(ChatMessage.session_id == session.id)
        .order_by(ChatMessage.created_at)
        .limit(20)
    )
    history_result = await db.execute(history_q)
    history = [
        {
            "role": m.role.value if hasattr(m.role, "value") else m.role,
            "content": m.content,
        }
        for m in history_result.scalars().all()
    ]

    # Execute skill
    refs: list[dict] = []
    if skill == "summarize":
        response_text, refs = await _skill_summarize(
            topic, db, language, user_id=user_id
        )
    elif skill == "research":
        response_text, refs = await _skill_research(
            message, topic, db, language, user_id=user_id
        )
    elif skill == "discover":
        response_text, refs = await _skill_discover(user_id, db, language)
    elif skill == "trends":
        response_text, refs = await _skill_trends(db, language, user_id=user_id)
    elif skill == "newsforge":
        response_text, refs = await _skill_newsforge(
            message, topic, db, language, user_id=user_id
        )
    elif skill == "briefing":
        response_text, refs = await _skill_briefing(user_id, db, language)
    else:
        response_text, refs = await _skill_general(message, history, language)

    # Save assistant response
    assistant_msg = ChatMessage(
        session_id=session.id,
        role=ChatRole.ASSISTANT,
        content=response_text,
        skill_used=skill,
        references=refs,
    )
    db.add(assistant_msg)

    # Update session metadata
    session.message_count = (session.message_count or 0) + 2
    session.updated_at = datetime.now(timezone.utc)
    # Auto-title from first user message
    if session.title == "New conversation" and message:
        session.title = message[:100]
    if session.metadata_ is None:
        session.metadata_ = {}

    await db.flush()

    return {
        "session_id": str(session.id),
        "message_id": str(assistant_msg.id),
        "content": response_text,
        "skill_used": skill,
        "references": refs,
        "session_title": session.title,
    }


async def chat_stream(
    session_id,
    user_id,
    message: str,
    db: AsyncSession,
    language: str = "en",
) -> AsyncIterator[str]:
    """Stream a chat response. Yields SSE-formatted chunks."""
    import uuid as _uuid

    # Get or create session
    if session_id:
        result = await db.execute(
            select(ChatSession).where(
                ChatSession.id == session_id,
                ChatSession.user_id == user_id,
            )
        )
        session = result.scalar_one_or_none()
        if not session:
            yield f"data: {json.dumps({'error': 'Session not found'})}\n\n"
            return
    else:
        session = ChatSession(user_id=user_id)
        db.add(session)
        await db.flush()

    # Save user message
    user_msg = ChatMessage(
        session_id=session.id,
        role=ChatRole.USER,
        content=message,
    )
    db.add(user_msg)
    await db.flush()

    # Route to skill
    skill, topic = await _route_skill(message)

    # Send skill info
    yield f"data: {json.dumps({'type': 'skill', 'skill': skill, 'session_id': str(session.id)})}\n\n"

    # Build context based on skill
    lang_name = LANGUAGE_NAMES.get(language, language)

    # For streaming, we use the general approach — collect context, then stream LLM
    system_prompt = ""
    user_prompt = message
    refs: list[dict] = []
    hist_messages: list[dict] | None = (
        None  # set for general skill to pass full conv history
    )

    # Build source filter once for all skills that need it
    source_filter = await _get_source_filter_for_user(user_id, db)

    if skill == "summarize":
        if topic:
            articles = await _find_relevant_articles_for_topic(
                topic, db, limit=15, days=7, source_filter=source_filter
            )
        else:
            since = datetime.now(timezone.utc) - timedelta(days=7)
            result = await db.execute(
                select(Article)
                .join(Source, Article.source_id == Source.id)
                .where(
                    Article.is_deleted == False,
                    Article.status == ArticleStatus.READY,
                    Article.ingested_at >= since,
                    source_filter,
                )
                .order_by(desc(Article.ingested_at))
                .limit(15)
            )
            articles = list(result.scalars().all())

        source_map = await _get_source_map(articles, db)

        context_parts = []
        for a in articles:
            context_parts.append(f"[{a.title}] ({a.url})\n{(a.plaintext or '')[:300]}")
            refs.append(_build_ref(a, source_map))

        if not articles:
            system_prompt = (
                f"You are a news summarisation assistant. Respond in {lang_name}."
            )
            user_prompt = f"No recent articles found for topic: {topic or 'latest news'}. Inform the user politely."
        else:
            system_prompt = f"You are a news summarisation assistant. Summarise the key developments. Group related stories. Use **bold** for key facts. Use bullet points. Avoid Markdown tables. Respond in {lang_name}."
            user_prompt = (
                f"Topic: {topic or 'Latest news'}\n\nARTICLES:\n"
                + "\n---\n".join(context_parts)
            )

    elif skill == "research":
        search_term = topic or message
        relevant = await _find_relevant_articles_for_topic(
            search_term, db, limit=10, days=30, source_filter=source_filter
        )

        source_map = await _get_source_map(relevant, db)
        context_parts = []
        for a in relevant:
            context_parts.append(f"[{a.title}] ({a.url})\n{(a.plaintext or '')[:500]}")
            refs.append(_build_ref(a, source_map))

        if not relevant:
            system_prompt = f"You are a research assistant for a news platform. Respond in {lang_name}."
            user_prompt = f"QUESTION: {message}\n\nNo relevant articles were found in the knowledge base. Inform the user politely and suggest they rephrase or ask about a recently covered topic."
        else:
            system_prompt = f"You are a research assistant. Answer based ONLY on the articles provided. Cite sources. Use **bold** for key facts. Use bullet lists for structure. Avoid Markdown tables. Respond in {lang_name}."
            user_prompt = f"QUESTION: {message}\n\nARTICLES:\n" + "\n---\n".join(
                context_parts
            )

    elif skill == "trends":
        since = datetime.now(timezone.utc) - timedelta(days=3)
        q = (
            select(Article.topics, Article.title, Article.id, Article.url)
            .join(Source, Article.source_id == Source.id)
            .where(
                Article.is_deleted == False,
                Article.status == ArticleStatus.READY,
                Article.ingested_at >= since,
                source_filter,
            )
            .order_by(desc(Article.ingested_at))
            .limit(200)
        )
        result = await db.execute(q)
        rows = result.all()

        topic_counts: Counter = Counter()
        topic_articles: dict[str, list] = {}
        for topics_, title, aid, url in rows:
            if topics_:
                for t in topics_:
                    topic_counts[t] += 1
                    if t not in topic_articles:
                        topic_articles[t] = []
                    if len(topic_articles[t]) < 3:
                        topic_articles[t].append(
                            {"id": str(aid), "title": title, "url": url}
                        )

        trending = topic_counts.most_common(10)
        trend_parts = []
        for t, c in trending:
            exs = topic_articles.get(t, [])
            refs.extend(exs)
            titles = ", ".join(e["title"] or "Untitled" for e in exs[:2])
            trend_parts.append(f"- **{t}** ({c} articles) — e.g. {titles}")

        system_prompt = f"You are a trend analyst. Present the trending topics engagingly. Explain significance. Use **bold** headings and bullet points. Avoid Markdown tables. Respond in {lang_name}."
        user_prompt = "Trending topics:\n" + "\n".join(trend_parts)

    elif skill == "discover":
        from app.models.seen import UserArticleSeen

        since = datetime.now(timezone.utc) - timedelta(days=30)
        q = (
            select(Article.topics)
            .join(UserArticleSeen, UserArticleSeen.article_id == Article.id)
            .where(
                UserArticleSeen.user_id == user_id,
                UserArticleSeen.seen_at >= since,
            )
        )
        result = await db.execute(q)
        rows = result.scalars().all()
        tc: Counter = Counter()
        for topics_ in rows:
            if topics_:
                for t in topics_:
                    tc[t] += 1
        top = [t for t, _ in tc.most_common(10)]
        system_prompt = f"You are a topic discovery assistant. Suggest 5-8 NEW related topics. Explain connections. Use bullet lists and bold headings. Avoid Markdown tables. Respond in {lang_name}."
        user_prompt = f"My top reading topics: {', '.join(top) if top else 'Not enough history yet'}"

    elif skill == "newsforge":
        # NewsForge generates long drafts — call skill directly and yield full content
        draft_text, draft_refs = await _skill_newsforge(
            message, topic, db, language, user_id=user_id
        )
        if draft_refs:
            yield f"data: {json.dumps({'type': 'references', 'references': draft_refs[:10]})}\n\n"
        yield f"data: {json.dumps({'type': 'content', 'content': draft_text})}\n\n"
        # Save message
        assistant_msg = ChatMessage(
            session_id=session.id,
            role=ChatRole.ASSISTANT,
            content=draft_text,
            skill_used=skill,
            references=draft_refs[:10],
        )
        db.add(assistant_msg)
        session.message_count = (session.message_count or 0) + 2
        session.updated_at = datetime.now(timezone.utc)
        if session.title == "New conversation" and message:
            session.title = message[:100]
        yield f"data: {json.dumps({'type': 'done', 'skill': skill, 'session_id': str(session.id), 'session_title': session.title})}\n\n"
        return

    elif skill == "briefing":
        # Briefing — generate personalized daily digest (same pattern as newsforge)
        brief_text, brief_refs = await _skill_briefing(user_id, db, language)
        if brief_refs:
            yield f"data: {json.dumps({'type': 'references', 'references': brief_refs[:10]})}\n\n"
        yield f"data: {json.dumps({'type': 'content', 'content': brief_text})}\n\n"
        assistant_msg = ChatMessage(
            session_id=session.id,
            role=ChatRole.ASSISTANT,
            content=brief_text,
            skill_used=skill,
            references=brief_refs[:10],
        )
        db.add(assistant_msg)
        session.message_count = (session.message_count or 0) + 2
        session.updated_at = datetime.now(timezone.utc)
        if session.title == "New conversation" and message:
            session.title = message[:100]
        yield f"data: {json.dumps({'type': 'done', 'skill': skill, 'session_id': str(session.id), 'session_title': session.title})}\n\n"
        return

    else:
        # General — fetch and inject full conversation history into the LLM call
        history_q = (
            select(ChatMessage)
            .where(ChatMessage.session_id == session.id)
            .order_by(ChatMessage.created_at)
            .limit(20)
        )
        history_result = await db.execute(history_q)
        conv_msgs = history_result.scalars().all()
        _gen_sys = (
            "You are DukiNews AI Assistant — an intelligent, professional news companion. "
            "Help users discover, understand, explore, and analyze news with accuracy and depth. "
            "Available skills: summarize news, research topics, identify trends, discover interests, "
            "compose articles with NewsForge, and generate daily briefings. "
            "Be concise, cite sources when relevant, use **bold** for key facts, and "
            f"maintain conversational context. Respond in {lang_name}."
        )
        system_prompt = _gen_sys
        user_prompt = message
        # Build full history for the LLM (msgs already includes the current user message from flush)
        hist_messages = [{"role": "system", "content": _gen_sys}]
        for _m in conv_msgs:
            _r = _m.role.value if hasattr(_m.role, "value") else _m.role
            hist_messages.append({"role": _r, "content": _m.content})

    # Send refs before streaming content
    if refs:
        yield f"data: {json.dumps({'type': 'references', 'references': refs[:10]})}\n\n"

    if not client:
        yield f"data: {json.dumps({'type': 'content', 'content': 'AI service unavailable.'})}\n\n"
        yield f"data: {json.dumps({'type': 'done'})}\n\n"
        return

    # Stream the LLM response
    full_response = []
    try:
        # For general skill, hist_messages carries the full conversation history.
        # For all other skills, use the single system+user pair built above.
        llm_msgs = (
            hist_messages
            if hist_messages is not None
            else [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ]
        )
        stream = await client.chat.completions.create(
            model=settings.OPENAI_MODEL,
            messages=llm_msgs,
            temperature=0.3,
            max_tokens=1200,
            stream=True,
        )
        async for chunk in stream:
            if chunk.choices and chunk.choices[0].delta.content:
                text = chunk.choices[0].delta.content
                full_response.append(text)
                yield f"data: {json.dumps({'type': 'content', 'content': text})}\n\n"
    except Exception as e:
        logger.warning("Agent stream error: %s", e)
        error_msg = "Error generating response."
        full_response.append(error_msg)
        yield f"data: {json.dumps({'type': 'content', 'content': error_msg})}\n\n"

    response_text = "".join(full_response)

    # Generate suggested follow-up questions for informational skills (best-effort)
    if skill in ("summarize", "research", "trends") and response_text and client:
        try:
            sug_resp = await client.chat.completions.create(
                model=settings.OPENAI_MODEL,
                messages=[
                    {
                        "role": "system",
                        "content": (
                            f"The user asked: {message}\n"
                            "Generate exactly 3 concise follow-up questions they might ask next. "
                            'Return JSON only: {"questions": ["Q1", "Q2", "Q3"]}. '
                            f"Write in {lang_name}. Keep each question under 12 words."
                        ),
                    },
                    {"role": "user", "content": "Generate follow-up questions."},
                ],
                temperature=0.7,
                max_tokens=120,
                response_format={"type": "json_object"},
            )
            sug_data = json.loads(sug_resp.choices[0].message.content or "{}")
            suggestions = sug_data.get("questions", [])[:3]
            if suggestions:
                yield f"data: {json.dumps({'type': 'suggestions', 'suggestions': suggestions})}\n\n"
        except Exception:
            pass  # suggestions are best-effort

    # Save the complete response
    assistant_msg = ChatMessage(
        session_id=session.id,
        role=ChatRole.ASSISTANT,
        content=response_text,
        skill_used=skill,
        references=refs[:10],
    )
    db.add(assistant_msg)
    session.message_count = (session.message_count or 0) + 2
    session.updated_at = datetime.now(timezone.utc)
    if session.title == "New conversation" and message:
        session.title = message[:100]

    yield f"data: {json.dumps({'type': 'done', 'skill': skill, 'session_id': str(session.id), 'session_title': session.title})}\n\n"


# ── Session management ───────────────────────────────────────────────


async def get_sessions(
    user_id, db: AsyncSession, limit: int = 20, offset: int = 0
) -> list[dict]:
    """List user's chat sessions, most recent first."""
    q = (
        select(ChatSession)
        .where(ChatSession.user_id == user_id, ChatSession.is_archived == "false")
        .order_by(desc(ChatSession.updated_at))
        .offset(offset)
        .limit(limit)
    )
    result = await db.execute(q)
    sessions = result.scalars().all()
    return [
        {
            "id": str(s.id),
            "title": s.title,
            "message_count": s.message_count,
            "created_at": s.created_at.isoformat() if s.created_at else None,
            "updated_at": s.updated_at.isoformat() if s.updated_at else None,
        }
        for s in sessions
    ]


async def get_session_messages(
    session_id, user_id, db: AsyncSession
) -> list[dict] | None:
    """Get all messages in a chat session. Returns None if session not found."""
    # Verify ownership
    result = await db.execute(
        select(ChatSession).where(
            ChatSession.id == session_id,
            ChatSession.user_id == user_id,
        )
    )
    session = result.scalar_one_or_none()
    if not session:
        return None

    q = (
        select(ChatMessage)
        .where(ChatMessage.session_id == session_id)
        .order_by(ChatMessage.created_at)
    )
    result = await db.execute(q)
    messages = result.scalars().all()
    return [
        {
            "id": str(m.id),
            "role": m.role.value if hasattr(m.role, "value") else m.role,
            "content": m.content,
            "skill_used": m.skill_used,
            "references": m.references or [],
            "created_at": m.created_at.isoformat() if m.created_at else None,
        }
        for m in messages
    ]


async def delete_session(session_id, user_id, db: AsyncSession) -> bool:
    """Delete a chat session and its messages."""
    result = await db.execute(
        select(ChatSession).where(
            ChatSession.id == session_id,
            ChatSession.user_id == user_id,
        )
    )
    session = result.scalar_one_or_none()
    if not session:
        return False
    await db.delete(session)
    return True


# ── Trend computation (for background task) ──────────────────────────


async def compute_trends(db: AsyncSession) -> list[dict]:
    """Compute trending topics from recent articles. Called periodically."""
    since = datetime.now(timezone.utc) - timedelta(days=3)
    q = (
        select(
            Article.topics, Article.title, Article.id, Article.url, Article.ingested_at
        )
        .where(
            Article.is_deleted == False,
            Article.status == ArticleStatus.READY,
            Article.ingested_at >= since,
        )
        .order_by(desc(Article.ingested_at))
        .limit(500)
    )
    result = await db.execute(q)
    rows = result.all()

    topic_counts: Counter = Counter()
    topic_articles: dict[str, list] = {}
    for topics, title, aid, url, ingested_at in rows:
        if topics:
            for t in topics:
                topic_counts[t] += 1
                if t not in topic_articles:
                    topic_articles[t] = []
                if len(topic_articles[t]) < 5:
                    topic_articles[t].append(str(aid))

    now = datetime.now(timezone.utc)
    trends = []
    for topic, count in topic_counts.most_common(20):
        if count < 2:
            continue
        slug = topic.lower().strip().replace(" ", "-")
        # Upsert trend
        existing = await db.execute(select(Trend).where(Trend.topic_slug == slug))
        trend = existing.scalar_one_or_none()
        if trend:
            trend.score = float(count)
            trend.article_count = count
            trend.article_ids = topic_articles.get(topic, [])
            trend.window_start = since
            trend.window_end = now
        else:
            trend = Trend(
                topic=topic,
                topic_slug=slug,
                score=float(count),
                article_count=count,
                article_ids=topic_articles.get(topic, []),
                window_start=since,
                window_end=now,
            )
            db.add(trend)
        trends.append(
            {
                "topic": topic,
                "score": float(count),
                "article_count": count,
            }
        )

    return trends
