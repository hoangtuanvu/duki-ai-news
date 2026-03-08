"""Summary → snapshot offset mapping for explainability anchors."""

import logging
from uuid import UUID
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from app.models.summary import Summary
from app.models.anchor import Anchor
from app.models.article import Article
from app.services import ai_service

logger = logging.getLogger(__name__)


async def build_anchors_for_summary(summary_id: UUID, db: AsyncSession) -> list[Anchor]:
    """Build sentence-level anchors mapping summary text to source paragraphs."""
    result = await db.execute(select(Summary).where(Summary.id == summary_id))
    summary = result.scalar_one_or_none()
    if not summary:
        return []

    result = await db.execute(select(Article).where(Article.id == summary.article_id))
    article = result.scalar_one_or_none()
    if not article or not article.plaintext:
        return []

    # Split summary into sentences
    sentences = [s.strip() for s in summary.text.split(".") if s.strip()]

    anchor_data = await ai_service.build_anchors(sentences, article.plaintext)
    if not anchor_data:
        return []

    anchors = []
    for item in anchor_data:
        anchor = Anchor(
            summary_id=summary_id,
            sentence_index=item.get("sentence_index", 0),
            source_offsets=item.get("source_offsets", []),
            snippet=item.get("snippet", ""),
            confidence=item.get("confidence", 0.0),
        )
        db.add(anchor)
        anchors.append(anchor)

    return anchors


async def get_anchors_for_article(article_id: UUID, db: AsyncSession) -> list[Anchor]:
    """Get all anchors for all summaries of an article."""
    summaries = await db.execute(
        select(Summary.id).where(Summary.article_id == article_id)
    )
    summary_ids = [row[0] for row in summaries.all()]
    if not summary_ids:
        return []

    result = await db.execute(select(Anchor).where(Anchor.summary_id.in_(summary_ids)))
    return list(result.scalars().all())
