from uuid import UUID
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, desc
from app.database import get_db
from app.api.deps import get_current_user, check_guest_limit
from app.models.user import User
from app.models.generation_job import GenerationJob, JobStatus
from app.schemas.newsforge import GenerateRequest, GenerationJobResponse, ReviewRequest
from app.services import newsforge_service

router = APIRouter()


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
    article_ids = [UUID(aid) for aid in body.valid_article_ids]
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
    result = await db.execute(
        select(GenerationJob).where(GenerationJob.id == UUID(job_id))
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
    result = await db.execute(
        select(GenerationJob).where(GenerationJob.id == UUID(job_id))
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
        job.status = JobStatus.IN_REVIEW
        job.editor_id = current_user.id
        if body.diff:
            job.diff_from_draft = body.diff
    else:
        raise HTTPException(status_code=400, detail="Invalid action")

    return {"status": job.status.value}


@router.post("/generation_jobs/{job_id}/publish")
async def publish_generation_job(
    job_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(GenerationJob).where(GenerationJob.id == UUID(job_id))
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
    result = await db.execute(
        select(GenerationJob).where(
            GenerationJob.id == UUID(job_id),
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

    from app.services import ai_service

    # Build source context from provided article IDs
    article_ids = [UUID(aid) for aid in body.valid_article_ids]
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
