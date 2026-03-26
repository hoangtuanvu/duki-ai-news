from uuid import UUID
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, desc, or_
from app.database import get_db
from app.api.deps import get_current_user, check_guest_limit
from app.models.user import User
from app.models.article import Article
from app.models.generation_job import GenerationJob, JobStatus
from app.models.source import Source
from app.models.subscription import UserSourceSubscription
from app.schemas.newsforge import GenerateRequest, GenerationJobResponse, ReviewRequest
from app.services import newsforge_service, ai_service

router = APIRouter()


def _parse_job_uuid(job_id: str) -> UUID:
    """Parse job UUID safely without leaking format errors to clients."""
    try:
        return UUID(job_id)
    except (ValueError, TypeError):
        raise HTTPException(status_code=404, detail="Generation job not found")


async def _visible_article_ids_for_user(
    user: User,
    requested_ids: list[UUID],
    db: AsyncSession,
) -> list[UUID]:
    """Return only article IDs visible to the current authenticated user."""
    if not requested_ids:
        return []

    sub_result = await db.execute(
        select(UserSourceSubscription.source_id).where(
            UserSourceSubscription.user_id == user.id
        )
    )
    subscribed_ids = [row[0] for row in sub_result.all()]

    visibility_conditions = [
        Source.user_id == None,  # noqa: E711 — global sources
        Source.user_id == user.id,  # user-owned sources
    ]
    if subscribed_ids:
        visibility_conditions.append(Source.id.in_(subscribed_ids))

    result = await db.execute(
        select(Article.id)
        .join(Source, Source.id == Article.source_id)
        .where(
            Article.id.in_(requested_ids),
            or_(*visibility_conditions),
        )
    )
    return [row[0] for row in result.all()]


async def _visible_article_ids_for_guest(
    requested_ids: list[UUID],
    db: AsyncSession,
) -> list[UUID]:
    """Return only globally visible article IDs for guest generation."""
    if not requested_ids:
        return []

    result = await db.execute(
        select(Article.id)
        .join(Source, Source.id == Article.source_id)
        .where(
            Article.id.in_(requested_ids),
            Source.user_id == None,  # noqa: E711 — global sources only
        )
    )
    return [row[0] for row in result.all()]


@router.get("/generation_jobs", response_model=list[GenerationJobResponse])
async def list_generation_jobs(
    limit: int = Query(20, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List the current user's generation jobs, most recent first."""
    result = await db.execute(
        select(GenerationJob)
        .where(GenerationJob.user_id == current_user.id)
        .order_by(desc(GenerationJob.created_at))
        .limit(limit)
    )
    jobs = result.scalars().all()
    return [
        GenerationJobResponse(
            id=str(j.id),
            user_id=str(j.user_id),
            prompt=j.prompt,
            draft=j.draft,
            status=j.status.value,
            model=j.model,
            temperature=j.temperature,
            source_article_ids=[str(a) for a in (j.source_article_ids or [])],
            ai_watermark=j.ai_watermark,
            created_at=j.created_at,
            published_at=j.published_at,
        )
        for j in jobs
    ]


@router.post("/generate", response_model=GenerationJobResponse)
async def generate_draft(
    body: GenerateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Start a NewsForge draft generation."""
    requested_ids = [UUID(aid) for aid in body.valid_article_ids]
    article_ids = await _visible_article_ids_for_user(current_user, requested_ids, db)
    job = await newsforge_service.generate_draft(
        user_id=current_user.id,
        prompt=body.prompt,
        source_article_ids=article_ids,
        db=db,
    )
    await db.flush()

    return GenerationJobResponse(
        id=str(job.id),
        user_id=str(job.user_id),
        prompt=job.prompt,
        draft=job.draft,
        status=job.status.value,
        model=job.model,
        temperature=job.temperature,
        source_article_ids=[str(a) for a in (job.source_article_ids or [])],
        ai_watermark=job.ai_watermark,
        created_at=job.created_at,
        published_at=job.published_at,
    )


@router.get("/generation_jobs/{job_id}", response_model=GenerationJobResponse)
async def get_generation_job(
    job_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    parsed_job_id = _parse_job_uuid(job_id)
    result = await db.execute(
        select(GenerationJob).where(GenerationJob.id == parsed_job_id)
    )
    job = result.scalar_one_or_none()
    if not job:
        raise HTTPException(status_code=404, detail="Generation job not found")

    # Prevent information disclosure: non-admins can only view their own jobs
    if job.user_id != current_user.id and not current_user.is_admin:
        raise HTTPException(status_code=404, detail="Generation job not found")

    return GenerationJobResponse(
        id=str(job.id),
        user_id=str(job.user_id),
        prompt=job.prompt,
        draft=job.draft,
        status=job.status.value,
        model=job.model,
        temperature=job.temperature,
        source_article_ids=[str(a) for a in (job.source_article_ids or [])],
        ai_watermark=job.ai_watermark,
        created_at=job.created_at,
        published_at=job.published_at,
    )


@router.put("/generation_jobs/{job_id}/review")
async def review_generation_job(
    job_id: str,
    body: ReviewRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    parsed_job_id = _parse_job_uuid(job_id)
    result = await db.execute(
        select(GenerationJob).where(GenerationJob.id == parsed_job_id)
    )
    job = result.scalar_one_or_none()
    if not job:
        raise HTTPException(status_code=404, detail="Generation job not found")

    # Owners can review their own jobs; admins can review any job
    if job.user_id != current_user.id and not current_user.is_admin:
        raise HTTPException(status_code=404, detail="Generation job not found")

    if body.action == "approve":
        job.status = JobStatus.APPROVED
        job.editor_id = current_user.id
    elif body.action == "reject":
        job.status = JobStatus.REJECTED
        job.editor_id = current_user.id
    elif body.action == "modify":
        if not body.diff or not body.diff.strip():
            raise HTTPException(status_code=422, detail="Modified draft must not be empty")
        cleaned_draft = body.diff.strip()
        job.status = JobStatus.IN_REVIEW
        job.editor_id = current_user.id
        job.draft = cleaned_draft
        job.diff_from_draft = cleaned_draft
    else:
        raise HTTPException(status_code=400, detail="Invalid action")

    return {"status": job.status.value}


@router.post("/generation_jobs/{job_id}/publish")
async def publish_generation_job(
    job_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    parsed_job_id = _parse_job_uuid(job_id)
    result = await db.execute(
        select(GenerationJob).where(GenerationJob.id == parsed_job_id)
    )
    job = result.scalar_one_or_none()
    if not job:
        raise HTTPException(status_code=404, detail="Generation job not found")

    # Verify the job belongs to the current user (admins may override)
    if job.user_id != current_user.id and not current_user.is_admin:
        raise HTTPException(status_code=404, detail="Generation job not found")

    if job.status != JobStatus.APPROVED:
        raise HTTPException(
            status_code=400, detail="Job must be approved before publishing"
        )

    from datetime import datetime, timezone  # noqa: F811 - already imported at top, kept for clarity

    job.status = JobStatus.PUBLISHED
    job.published_at = datetime.now(timezone.utc)

    return {"status": "published", "published_at": job.published_at.isoformat()}


@router.delete("/generation_jobs/{job_id}")
async def delete_generation_job(
    job_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete a generation job owned by the current user."""
    parsed_job_id = _parse_job_uuid(job_id)
    result = await db.execute(
        select(GenerationJob).where(
            GenerationJob.id == parsed_job_id,
            GenerationJob.user_id == current_user.id,
        )
    )
    job = result.scalar_one_or_none()
    if not job:
        raise HTTPException(status_code=404, detail="Generation job not found")

    await db.delete(job)
    await db.flush()
    return {"message": "Generation job deleted"}


# ── Guest (unauthenticated) NewsForge ──────────────────────────────────────


@router.post("/guest/generate")
async def guest_generate_draft(
    body: GenerateRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Run NewsForge draft generation for unauthenticated guests.

    The result is returned inline — nothing is persisted to the DB.
    Rate-limited per IP per day.
    """
    await check_guest_limit("newsforge", request)

    # Build source context from provided article IDs
    requested_ids = [UUID(aid) for aid in body.valid_article_ids]
    article_ids = await _visible_article_ids_for_guest(requested_ids, db)
    context = await newsforge_service._build_context(article_ids, db)

    try:
        result = await ai_service.generate_draft(body.prompt, context)
    except Exception as exc:
        raise HTTPException(status_code=503, detail="AI service unavailable") from exc

    if not result:
        raise HTTPException(status_code=503, detail="AI service unavailable")

    draft, _token_usage = result

    return {
        "draft": draft,
        "prompt": body.prompt,
        "source_article_ids": [str(aid) for aid in article_ids],
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }


# ── Blogger/Editor Productivity Endpoints ─────────────────────────────────────


class SuggestTitlesRequest(BaseModel):
    draft: str


class SuggestTitlesResponse(BaseModel):
    titles: list[str]


class ArticleSearchResult(BaseModel):
    id: str
    title: str
    source_name: str | None
    published_at: str | None


@router.post("/newsforge/suggest-titles", response_model=SuggestTitlesResponse)
async def suggest_titles(
    body: SuggestTitlesRequest,
    current_user: User = Depends(get_current_user),
):
    """Generate 5 compelling headline options for a draft article."""
    if not body.draft or len(body.draft.strip()) < 50:
        raise HTTPException(status_code=422, detail="Draft must be at least 50 characters")
    titles = await ai_service.suggest_titles(body.draft.strip(), count=5)
    if titles is None:
        raise HTTPException(status_code=503, detail="AI service unavailable")
    return SuggestTitlesResponse(titles=titles)


@router.get("/newsforge/suggest-seo", response_model=dict)
async def suggest_seo_description(
    draft: str = Query(..., min_length=50, max_length=8000),
    current_user: User = Depends(get_current_user),
):
    """Generate a SEO meta description (≤160 chars) for a draft."""
    description = await ai_service.generate_seo_description(draft)
    if description is None:
        raise HTTPException(status_code=503, detail="AI service unavailable")
    return {"description": description.strip()[:160]}


@router.get("/newsforge/search-articles", response_model=list[ArticleSearchResult])
async def search_articles_for_newsforge(
    q: str = Query(..., min_length=1, max_length=200),
    limit: int = Query(10, ge=1, le=30),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Search articles by title for use as NewsForge sources.

    Returns articles the user has access to (from their subscribed sources and
    global sources), ordered by recency.
    """
    # Sanitize and build simple ILIKE pattern
    safe_q = q.strip().replace("%", "").replace("_", "\\_")
    pattern = f"%{safe_q}%"

    # Build source visibility filter (global + owned + subscribed)
    sub_result = await db.execute(
        select(UserSourceSubscription.source_id).where(
            UserSourceSubscription.user_id == current_user.id
        )
    )
    subscribed_ids = [row[0] for row in sub_result.all()]
    visibility_conditions = [
        Source.user_id == None,  # noqa: E711 — global sources
        Source.user_id == current_user.id,  # user-owned
    ]
    if subscribed_ids:
        visibility_conditions.append(Source.id.in_(subscribed_ids))
    source_filter = or_(*visibility_conditions)

    result = await db.execute(
        select(Article.id, Article.title, Article.published_at, Source.name.label("source_name"))
        .join(Source, Source.id == Article.source_id, isouter=True)
        .where(
            Article.title.ilike(pattern, escape="\\"),
            source_filter,
        )
        .order_by(desc(Article.published_at))
        .limit(limit)
    )
    rows = result.all()
    return [
        ArticleSearchResult(
            id=str(row.id),
            title=row.title or "",
            source_name=row.source_name,
            published_at=row.published_at.isoformat() if row.published_at else None,
        )
        for row in rows
    ]
