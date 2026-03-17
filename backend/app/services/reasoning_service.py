"""Reasoning agent — multi-stage analysis pipeline for URLs, topics, and articles.

Pipeline stages:
  1. Discover & Fetch — search DB by topic + download URLs + extract article text
  2. Entity Extraction — people, organisations, locations, topics
  3. Analysis — sentiment, importance, topic classification, key claims
  4. Cross-reference — verify claims across sources
  5. Deduplication — cluster similar stories
  6. Insight Generation — summary, key takeaways, market/tech impact
"""

import hashlib
import json
import logging
from datetime import datetime, timezone, timedelta
from typing import Optional
from uuid import UUID

import httpx
import trafilatura
from sqlalchemy import select, desc, or_, func
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.analysis_job import AnalysisJob, AnalysisStatus
from app.models.article import Article, ArticleStatus
from app.services.ai_service import _chat_json, LANGUAGE_NAMES

logger = logging.getLogger(__name__)

# ── Analysis templates ──────────────────────────────────────────────

ANALYSIS_TEMPLATES = {
    "market": {
        "prompt": "Focus on market dynamics, competitive landscape, pricing implications, and business impact. Provide actionable market intelligence.",
        "label": "Market Analysis",
    },
    "competitor": {
        "prompt": "Analyze competitive positioning, strengths and weaknesses of companies mentioned, market share shifts, and strategic moves.",
        "label": "Competitor Analysis",
    },
    "tech_review": {
        "prompt": "Focus on technical capabilities, performance benchmarks, developer impact, and adoption trajectory of the technologies discussed.",
        "label": "Technology Review",
    },
    "risk": {
        "prompt": "Identify risks, regulatory concerns, geopolitical factors, security vulnerabilities, and potential negative outcomes.",
        "label": "Risk Assessment",
    },
    "trend": {
        "prompt": "Identify emerging trends, pattern shifts, growth trajectories, and predict future developments based on the evidence.",
        "label": "Trend Analysis",
    },
}


# ── Stage 0: Topic Discovery ───────────────────────────────────────


async def stage_discover_articles(
    topic: str, db: AsyncSession, *, limit: int = 10, days: int = 14
) -> list[dict]:
    """Find relevant articles in the DB by topic keyword search."""
    since = datetime.now(timezone.utc) - timedelta(days=days)
    keywords = [kw.strip().lower() for kw in topic.split() if len(kw.strip()) >= 2]
    if not keywords:
        return []

    conditions = []
    for kw in keywords:
        pattern = f"%{kw}%"
        conditions.append(
            or_(
                func.lower(Article.title).like(pattern),
                func.lower(Article.plaintext).like(pattern),
            )
        )

    query = (
        select(Article)
        .where(
            Article.status == ArticleStatus.READY,
            Article.published_at >= since,
            *conditions,
        )
        .order_by(desc(Article.published_at))
        .limit(limit)
    )
    result = await db.execute(query)
    articles = result.scalars().all()

    return [
        {
            "url": a.url,
            "title": a.title or "",
            "text": (a.plaintext or "")[:10000],
            "author": "",
            "published_at": a.published_at.isoformat() if a.published_at else "",
            "hostname": "",
            "article_id": str(a.id),
            "discovered_by_topic": True,
        }
        for a in articles
        if a.plaintext
    ]


# ── Stage 1: Fetch & Extract ────────────────────────────────────────


async def _fetch_url_content(url: str) -> Optional[dict]:
    """Fetch a single URL and extract its article content."""
    try:
        async with httpx.AsyncClient(
            follow_redirects=True,
            timeout=20,
            headers={"User-Agent": "DukiNewsBot/1.0"},
        ) as client:
            resp = await client.get(url)
            resp.raise_for_status()

        html = resp.text
        text = trafilatura.extract(
            html,
            include_comments=False,
            include_tables=True,
            no_fallback=False,
        )
        if not text or len(text.strip()) < 50:
            return None

        # Extract metadata
        metadata = trafilatura.extract(
            html,
            output_format="json",
            include_comments=False,
        )
        meta = {}
        if metadata:
            try:
                meta = json.loads(metadata)
            except (json.JSONDecodeError, TypeError):
                pass

        return {
            "url": url,
            "title": meta.get("title", ""),
            "text": text[:10000],  # Cap at 10k chars
            "author": meta.get("author", ""),
            "published_at": meta.get("date", ""),
            "hostname": meta.get("hostname", ""),
        }
    except Exception as e:
        logger.warning("Failed to fetch URL %s: %s", url, e)
        return None


async def _fetch_articles_from_db(
    article_ids: list[UUID], db: AsyncSession
) -> list[dict]:
    """Load existing articles from the database."""
    if not article_ids:
        return []
    result = await db.execute(select(Article).where(Article.id.in_(article_ids)))
    articles = result.scalars().all()
    return [
        {
            "url": a.url,
            "title": a.title or "",
            "text": (a.plaintext or "")[:10000],
            "author": "",
            "published_at": a.published_at.isoformat() if a.published_at else "",
            "hostname": "",
            "article_id": str(a.id),
        }
        for a in articles
        if a.plaintext
    ]


async def stage_fetch(job: AnalysisJob, db: AsyncSession) -> list[dict]:
    """Stage 1: Fetch content from URLs, DB articles, and/or topic discovery."""
    contents = []

    # Discover by topic
    if job.input_topic:
        discovered = await stage_discover_articles(job.input_topic, db)
        contents.extend(discovered)

    # Fetch from URLs
    if job.input_urls:
        for url in job.input_urls:
            content = await _fetch_url_content(url)
            if content:
                contents.append(content)

    # Load from DB article IDs
    if job.input_article_ids:
        db_contents = await _fetch_articles_from_db(job.input_article_ids, db)
        contents.extend(db_contents)

    return contents


# ── Stage 2: Entity Extraction ──────────────────────────────────────


async def stage_extract_entities(contents: list[dict], language: str = "en") -> dict:
    """Stage 2: Extract named entities from all fetched content."""
    if not contents:
        return {"people": [], "organizations": [], "locations": [], "topics": []}

    combined_text = "\n---\n".join(
        f"[{c.get('title', 'Untitled')}]\n{c['text'][:3000]}" for c in contents
    )
    lang_name = LANGUAGE_NAMES.get(language, language)

    result = await _chat_json(
        system=(
            "You are a named entity extraction expert. Extract all named entities from the news articles below. "
            "Categorize them into: people, organizations, locations, topics. "
            "Remove duplicates. Be thorough but precise. "
            f"Respond entirely in {lang_name}. "
            'Return JSON: {"people": [...], "organizations": [...], "locations": [...], "topics": [...]}'
        ),
        user=combined_text[:8000],
        temperature=0.1,
        max_tokens=600,
    )
    return result or {"people": [], "organizations": [], "locations": [], "topics": []}


# ── Stage 3: Analysis ───────────────────────────────────────────────


async def stage_analyze(
    contents: list[dict], entities: dict, language: str = "en"
) -> list[dict]:
    """Stage 3: Analyze each piece of content — sentiment, importance, claims."""
    analyses = []
    lang_name = LANGUAGE_NAMES.get(language, language)

    for content in contents:
        result = await _chat_json(
            system=(
                "Analyze this news article. Classify the main topic, assess sentiment "
                "(positive/negative/neutral/mixed), score importance from 0.0 to 1.0, "
                "and extract up to 5 key factual claims made in the article. "
                f"Respond in {lang_name}. "
                'Return JSON: {"topic_category": "...", "sentiment": "...", '
                '"importance_score": 0.85, "key_claims": ["...", "..."]}'
            ),
            user=(
                f"Known entities: {json.dumps(entities, ensure_ascii=False)}\n\n"
                f"Title: {content.get('title', '')}\n"
                f"Article:\n{content['text'][:4000]}"
            ),
            temperature=0.2,
            max_tokens=400,
        )
        analyses.append(
            {
                "url": content.get("url", ""),
                "title": content.get("title", ""),
                **(
                    result
                    or {
                        "topic_category": "unknown",
                        "sentiment": "neutral",
                        "importance_score": 0.5,
                        "key_claims": [],
                    }
                ),
            }
        )

    return analyses


# ── Stage 4: Deduplication ──────────────────────────────────────────


async def stage_deduplicate(contents: list[dict]) -> list[dict]:
    """Stage 4: Cluster similar stories by content hash similarity."""
    if len(contents) <= 1:
        return contents

    seen_hashes: dict[str, int] = {}
    unique_contents = []
    clusters: list[dict] = []

    for c in contents:
        # Simple hash-based dedup on first 500 chars
        text_key = (c.get("text", "") or "")[:500].strip().lower()
        h = hashlib.sha256(text_key.encode()).hexdigest()[:16]

        if h in seen_hashes:
            # Mark as duplicate of existing cluster
            idx = seen_hashes[h]
            if "related_urls" not in clusters[idx]:
                clusters[idx]["related_urls"] = []
            clusters[idx]["related_urls"].append(c.get("url", ""))
        else:
            seen_hashes[h] = len(clusters)
            clusters.append({**c})
            unique_contents.append(c)

    return clusters if clusters else contents


# ── Stage 5: Cross-Reference Verification ───────────────────────────


async def stage_cross_reference(
    analyses: list[dict], language: str = "en"
) -> list[dict]:
    """Stage 5: Cross-reference key claims across different sources to verify facts."""
    if len(analyses) < 2:
        return []

    lang_name = LANGUAGE_NAMES.get(language, language)

    # Collect all claims with their source titles
    claims_context = []
    for a in analyses:
        title = a.get("title", "Unknown")
        for claim in a.get("key_claims", []):
            claims_context.append(f"[{title}] {claim}")

    if not claims_context:
        return []

    result = await _chat_json(
        system=(
            "You are a fact-checking expert. Given claims from multiple news sources, "
            "cross-reference them to identify which claims are corroborated by multiple "
            "sources, which are unique to one source, and which claims contradict each other. "
            f"Respond in {lang_name}. "
            'Return JSON: {"cross_references": [{'
            '"claim": "the factual claim",'
            '"sources_supporting": ["Source A", "Source B"],'
            '"sources_conflicting": ["Source C"],'
            '"verdict": "verified|unverified|disputed",'
            '"confidence": 0.85'
            "}]}"
        ),
        user="\n".join(claims_context[:50]),  # Cap at 50 claims
        temperature=0.2,
        max_tokens=800,
    )

    return (result or {}).get("cross_references", [])


# ── Stage 6: Insight Generation ─────────────────────────────────────


async def stage_generate_insights(
    contents: list[dict],
    entities: dict,
    analyses: list[dict],
    cross_refs: list[dict] | None = None,
    user_prompt: Optional[str] = None,
    template: Optional[str] = None,
    language: str = "en",
) -> dict:
    """Stage 6: Generate structured insights from all analyzed content."""
    lang_name = LANGUAGE_NAMES.get(language, language)

    # Build context
    context_parts = []
    for i, c in enumerate(contents):
        analysis = analyses[i] if i < len(analyses) else {}
        context_parts.append(
            f"Article {i + 1}: {c.get('title', 'Untitled')}\n"
            f"Sentiment: {analysis.get('sentiment', 'unknown')}, "
            f"Importance: {analysis.get('importance_score', 0.5)}\n"
            f"Key claims: {json.dumps(analysis.get('key_claims', []), ensure_ascii=False)}\n"
            f"Content: {c['text'][:2000]}"
        )

    context = "\n---\n".join(context_parts)

    # Add cross-reference context if available
    xref_context = ""
    if cross_refs:
        xref_lines = []
        for xr in cross_refs[:10]:
            verdict = xr.get("verdict", "unknown")
            claim = xr.get("claim", "")
            xref_lines.append(f"- [{verdict}] {claim}")
        xref_context = "\n\nFact-check results:\n" + "\n".join(xref_lines)

    extra_instruction = ""
    if user_prompt:
        extra_instruction += f"\nThe user specifically asks: {user_prompt}\nAddress their question in the insights."
    if template and template in ANALYSIS_TEMPLATES:
        extra_instruction += f"\n{ANALYSIS_TEMPLATES[template]['prompt']}"

    result = await _chat_json(
        system=(
            "You are an expert news analyst. Based on the articles and their analyses below, generate comprehensive insights. "
            "Provide: a concise executive summary, key takeaways, market impact analysis, "
            "technology implications, and actionable recommendations. "
            "Use **bold** for key facts and entities. "
            f"Respond entirely in {lang_name}. "
            f"{extra_instruction}"
            "Return JSON: {"
            '"title": "Analysis title",'
            '"executive_summary": "...",'
            '"key_takeaways": ["...", "..."],'
            '"market_impact": "...",'
            '"technology_implications": "...",'
            '"recommendations": ["...", "..."],'
            '"confidence_score": 0.85'
            "}"
        ),
        user=f"Entities: {json.dumps(entities, ensure_ascii=False)}\n\nArticles:\n{context[:7000]}{xref_context}",
        temperature=0.3,
        max_tokens=1200,
    )

    return result or {
        "title": "Analysis",
        "executive_summary": "Unable to generate insights.",
        "key_takeaways": [],
        "market_impact": "",
        "technology_implications": "",
        "recommendations": [],
        "confidence_score": 0.0,
    }


# ── Pipeline Runner ─────────────────────────────────────────────────


async def run_analysis_pipeline(
    job_id: UUID, db: AsyncSession, language: str = "en"
) -> AnalysisJob:
    """Run the full analysis pipeline for a given job."""
    result = await db.execute(select(AnalysisJob).where(AnalysisJob.id == job_id))
    job = result.scalar_one_or_none()
    if not job:
        raise ValueError(f"Job {job_id} not found")

    try:
        # Stage 1: Fetch
        job.status = AnalysisStatus.FETCHING
        job.current_step = "fetching"
        job.steps_completed = 0
        job.total_steps = 6
        await db.commit()

        contents = await stage_fetch(job, db)
        if not contents:
            job.status = AnalysisStatus.FAILED
            job.error_message = "Could not fetch content from any of the provided URLs, articles, or topic search."
            job.completed_at = datetime.now(timezone.utc)
            await db.commit()
            return job

        job.fetched_content = [
            {k: v for k, v in c.items() if k != "text"} for c in contents
        ]
        job.steps_completed = 1
        await db.commit()

        # Stage 2: Extract entities
        job.status = AnalysisStatus.ANALYZING
        job.current_step = "extracting_entities"
        await db.commit()

        entities = await stage_extract_entities(contents, language)
        job.entities = entities
        job.steps_completed = 2
        await db.commit()

        # Stage 3: Analyze
        job.current_step = "analyzing"
        await db.commit()

        analyses = await stage_analyze(contents, entities, language)
        job.analysis = analyses
        job.steps_completed = 3
        await db.commit()

        # Stage 4: Deduplicate
        job.current_step = "deduplicating"
        await db.commit()

        deduplicated = await stage_deduplicate(contents)
        job.steps_completed = 4
        await db.commit()

        # Stage 5: Cross-reference verification
        job.current_step = "cross_referencing"
        await db.commit()

        cross_refs = await stage_cross_reference(analyses, language)
        job.cross_references = cross_refs
        job.steps_completed = 5
        await db.commit()

        # Stage 6: Generate insights
        job.current_step = "generating_insights"
        await db.commit()

        insights = await stage_generate_insights(
            deduplicated,
            entities,
            analyses,
            cross_refs,
            job.user_prompt,
            job.template,
            language,
        )
        job.insights = insights
        if not job.title and insights.get("title"):
            job.title = insights["title"][:500]
        job.steps_completed = 6
        job.status = AnalysisStatus.COMPLETED
        job.current_step = "completed"
        job.completed_at = datetime.now(timezone.utc)
        await db.commit()

        return job

    except Exception as e:
        logger.error("Analysis pipeline failed for job %s: %s", job_id, e)
        job.status = AnalysisStatus.FAILED
        job.error_message = str(e)[:500]
        job.completed_at = datetime.now(timezone.utc)
        await db.commit()
        return job


async def get_user_jobs(
    user_id: UUID,
    db: AsyncSession,
    limit: int = 20,
    offset: int = 0,
    status_filter: Optional[str] = None,
) -> list[AnalysisJob]:
    """List analysis jobs for a user, most recent first, with optional status filter."""
    query = select(AnalysisJob).where(AnalysisJob.user_id == user_id)
    if status_filter:
        try:
            status_enum = AnalysisStatus(status_filter)
            query = query.where(AnalysisJob.status == status_enum)
        except ValueError:
            pass  # Ignore invalid status filter
    query = query.order_by(desc(AnalysisJob.created_at)).limit(limit).offset(offset)
    result = await db.execute(query)
    return list(result.scalars().all())


async def get_job_by_id(
    job_id: UUID, user_id: UUID, db: AsyncSession
) -> Optional[AnalysisJob]:
    """Get a specific job, scoped to the user."""
    result = await db.execute(
        select(AnalysisJob).where(
            AnalysisJob.id == job_id,
            AnalysisJob.user_id == user_id,
        )
    )
    return result.scalar_one_or_none()


def export_job_markdown(job: AnalysisJob) -> str:
    """Export a completed job's insights as formatted markdown."""
    parts = []
    insights = job.insights or {}
    title = insights.get("title") or job.title or "Analysis"
    parts.append(f"# {title}\n")

    if job.created_at:
        parts.append(f"*Generated: {job.created_at.strftime('%Y-%m-%d %H:%M UTC')}*\n")

    if insights.get("executive_summary"):
        parts.append(f"## Executive Summary\n\n{insights['executive_summary']}\n")

    if insights.get("key_takeaways"):
        parts.append("## Key Takeaways\n")
        for item in insights["key_takeaways"]:
            parts.append(f"- {item}")
        parts.append("")

    if job.cross_references:
        parts.append("## Fact Verification\n")
        for xr in job.cross_references:
            verdict = xr.get("verdict", "unknown")
            claim = xr.get("claim", "")
            icon = {"verified": "✅", "disputed": "⚠️"}.get(verdict, "❓")
            parts.append(f"- {icon} **{verdict.upper()}**: {claim}")
        parts.append("")

    if insights.get("market_impact"):
        parts.append(f"## Market Impact\n\n{insights['market_impact']}\n")

    if insights.get("technology_implications"):
        parts.append(
            f"## Technology Implications\n\n{insights['technology_implications']}\n"
        )

    if insights.get("recommendations"):
        parts.append("## Recommendations\n")
        for item in insights["recommendations"]:
            parts.append(f"- {item}")
        parts.append("")

    if job.entities:
        entities = job.entities
        parts.append("## Entities\n")
        if entities.get("people"):
            parts.append(f"**People:** {', '.join(entities['people'])}")
        if entities.get("organizations"):
            parts.append(f"**Organizations:** {', '.join(entities['organizations'])}")
        if entities.get("locations"):
            parts.append(f"**Locations:** {', '.join(entities['locations'])}")
        if entities.get("topics"):
            parts.append(f"**Topics:** {', '.join(entities['topics'])}")
        parts.append("")

    if job.fetched_content:
        parts.append("## Sources\n")
        for src in job.fetched_content:
            url = src.get("url", "")
            title = src.get("title") or src.get("hostname") or url
            parts.append(f"- [{title}]({url})")
        parts.append("")

    confidence = insights.get("confidence_score", 0)
    parts.append(
        f"\n---\n*Confidence: {round(confidence * 100)}% | Powered by Duki AI News Reasoning Agent*"
    )

    return "\n".join(parts)


def get_templates() -> list[dict]:
    """Return available analysis templates."""
    return [
        {"id": key, "label": tpl["label"], "prompt": tpl["prompt"]}
        for key, tpl in ANALYSIS_TEMPLATES.items()
    ]
