"""NewsForge generation pipeline — draft generation + provenance."""

import logging
from hashlib import sha256
from datetime import datetime, timezone
from uuid import UUID
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from app.config import settings
from app.models.generation_job import GenerationJob, JobStatus
from app.models.article import Article
from app.services import ai_service

logger = logging.getLogger(__name__)


def _watermark(user_id: UUID, draft: str) -> str:
    """Deterministic, non-secret watermark for audit trail."""
    payload = f"{user_id}:{sha256(draft.encode()).hexdigest()}:{datetime.now(timezone.utc).isoformat()}"
    return sha256(payload.encode()).hexdigest()[:32]


async def _build_context(article_ids: list[UUID], db: AsyncSession) -> str:
    """Fetch source articles and build context string."""
    if not article_ids:
        return ""
    result = await db.execute(select(Article).where(Article.id.in_(article_ids)))
    articles = result.scalars().all()
    parts = []
    for a in articles:
        parts.append(
            f"## {a.title or 'Untitled'}\nSource: {a.url}\n\n{(a.plaintext or '')[:3000]}"
        )
    return "\n\n---\n\n".join(parts)


async def generate_draft(
    user_id: UUID,
    prompt: str,
    source_article_ids: list[UUID],
    db: AsyncSession,
) -> GenerationJob:
    """Generate a NewsForge draft with mandatory provenance."""
    context = await _build_context(source_article_ids, db)
    result = await ai_service.generate_draft(prompt, context)

    if result:
        draft, token_usage = result
    else:
        draft = None
        token_usage = None

    watermark = _watermark(user_id, draft or "")

    job = GenerationJob(
        user_id=user_id,
        prompt=prompt,
        draft=draft,
        model=settings.OPENAI_MODEL,
        temperature=0.5,
        source_article_ids=source_article_ids,
        prompt_template="newsforge_v1",
        token_usage=token_usage,
        ai_watermark=watermark,
        status=JobStatus.GENERATED if draft else JobStatus.REJECTED,
    )
    db.add(job)
    return job
