"""Reasoning Agent — no-code analysis pipeline API.

Endpoints:
  POST /analyze              — Create a new analysis job (starts pipeline in background)
  GET  /jobs                 — List user's analysis jobs (with optional status filter)
  GET  /jobs/{job_id}        — Get full job details with insights
  POST /jobs/{job_id}/retry  — Retry a failed job
  GET  /jobs/{job_id}/export — Export analysis as markdown
  DELETE /jobs/{job_id}      — Delete an analysis job
  GET  /templates            — List available analysis templates
"""

import logging
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.database import get_db, AsyncSessionLocal
from app.models.analysis_job import AnalysisJob, AnalysisStatus
from app.models.user import User
from app.schemas.reasoning import (
    AnalysisCreateRequest,
    AnalysisJobResponse,
    AnalysisJobSummary,
    AnalysisExportResponse,
)
from app.services.reasoning_service import (
    run_analysis_pipeline,
    get_user_jobs,
    get_job_by_id,
    export_job_markdown,
    get_templates,
    ANALYSIS_TEMPLATES,
)

logger = logging.getLogger(__name__)

router = APIRouter()


async def _run_pipeline_background(job_id: UUID, language: str = "en"):
    """Run the analysis pipeline in a background task with its own DB session."""
    async with AsyncSessionLocal() as db:
        try:
            await run_analysis_pipeline(job_id, db, language=language)
        except Exception as e:
            logger.error(
                "Background analysis pipeline failed for job %s: %s", job_id, e
            )


@router.post("/analyze", response_model=AnalysisJobResponse)
async def create_analysis(
    req: AnalysisCreateRequest,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Create a new analysis job and start the pipeline in the background."""
    if not req.urls and not req.article_ids and not req.topic:
        raise HTTPException(
            status_code=400, detail="Provide at least one URL, article ID, or topic."
        )

    # Validate URLs are reasonable
    for url in req.urls:
        if not url.startswith(("http://", "https://")):
            raise HTTPException(status_code=400, detail=f"Invalid URL: {url}")

    # Validate template
    if req.template and req.template not in ANALYSIS_TEMPLATES:
        raise HTTPException(status_code=400, detail=f"Unknown template: {req.template}")

    job = AnalysisJob(
        user_id=user.id,
        input_urls=req.urls or [],
        input_article_ids=req.article_ids or [],
        input_topic=req.topic,
        template=req.template,
        user_prompt=req.prompt,
        language=req.language or "en",
        status=AnalysisStatus.PENDING,
        total_steps=6,
    )
    db.add(job)
    await db.commit()
    await db.refresh(job)

    # Start pipeline in background
    background_tasks.add_task(_run_pipeline_background, job.id, req.language)

    return _job_to_response(job)


@router.get("/jobs", response_model=list[AnalysisJobSummary])
async def list_jobs(
    limit: int = 20,
    offset: int = 0,
    status: Optional[str] = Query(
        None,
        description="Filter by status: pending, fetching, analyzing, completed, failed",
    ),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List user's analysis jobs with optional status filter."""
    jobs = await get_user_jobs(
        user.id, db, limit=min(limit, 50), offset=offset, status_filter=status
    )
    return [_job_to_summary(j) for j in jobs]


@router.get("/jobs/{job_id}", response_model=AnalysisJobResponse)
async def get_job(
    job_id: UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get full details of an analysis job."""
    job = await get_job_by_id(job_id, user.id, db)
    if not job:
        raise HTTPException(status_code=404, detail="Analysis job not found.")
    return _job_to_response(job)


@router.post("/jobs/{job_id}/retry", response_model=AnalysisJobResponse)
async def retry_job(
    job_id: UUID,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Retry a failed analysis job — resets status and reruns the pipeline."""
    job = await get_job_by_id(job_id, user.id, db)
    if not job:
        raise HTTPException(status_code=404, detail="Analysis job not found.")
    if job.status not in (AnalysisStatus.FAILED, AnalysisStatus.COMPLETED):
        raise HTTPException(
            status_code=400, detail="Can only retry failed or completed jobs."
        )

    # Reset job state
    job.status = AnalysisStatus.PENDING
    job.current_step = None
    job.steps_completed = 0
    job.total_steps = 6
    job.error_message = None
    job.completed_at = None
    job.fetched_content = None
    job.entities = None
    job.analysis = None
    job.cross_references = None
    job.insights = None
    await db.commit()
    await db.refresh(job)

    # Use the language stored with the job (set at creation time)
    job_language = getattr(job, "language", "en") or "en"
    background_tasks.add_task(_run_pipeline_background, job.id, job_language)
    return _job_to_response(job)


@router.get("/jobs/{job_id}/export", response_model=AnalysisExportResponse)
async def export_job(
    job_id: UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Export analysis results as markdown."""
    job = await get_job_by_id(job_id, user.id, db)
    if not job:
        raise HTTPException(status_code=404, detail="Analysis job not found.")
    if job.status != AnalysisStatus.COMPLETED:
        raise HTTPException(
            status_code=400, detail="Can only export completed analyses."
        )

    markdown = export_job_markdown(job)
    title = (job.insights or {}).get("title", job.title or "Analysis")
    return {"markdown": markdown, "title": title}


@router.delete("/jobs/{job_id}")
async def delete_job(
    job_id: UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete an analysis job."""
    job = await get_job_by_id(job_id, user.id, db)
    if not job:
        raise HTTPException(status_code=404, detail="Analysis job not found.")
    await db.delete(job)
    await db.commit()
    return {"ok": True}


@router.get("/templates")
async def list_templates(
    user: User = Depends(get_current_user),
):
    """List available analysis templates."""
    return get_templates()


def _job_to_response(job: AnalysisJob) -> dict:
    """Convert an AnalysisJob ORM object to a response dict."""
    return {
        "id": job.id,
        "title": job.title,
        "status": job.status.value if job.status else "pending",
        "input_urls": job.input_urls or [],
        "input_article_ids": job.input_article_ids or [],
        "input_topic": job.input_topic,
        "template": job.template,
        "language": getattr(job, "language", "en") or "en",
        "user_prompt": job.user_prompt,
        "fetched_content": job.fetched_content,
        "entities": job.entities,
        "analysis": job.analysis,
        "cross_references": job.cross_references,
        "insights": job.insights,
        "current_step": job.current_step,
        "steps_completed": job.steps_completed or 0,
        "total_steps": job.total_steps or 6,
        "error_message": job.error_message,
        "created_at": job.created_at,
        "completed_at": job.completed_at,
    }


def _job_to_summary(job: AnalysisJob) -> dict:
    """Convert an AnalysisJob to a lightweight summary dict."""
    return {
        "id": job.id,
        "title": job.title,
        "status": job.status.value if job.status else "pending",
        "input_urls": job.input_urls or [],
        "input_topic": job.input_topic,
        "template": job.template,
        "steps_completed": job.steps_completed or 0,
        "total_steps": job.total_steps or 6,
        "created_at": job.created_at,
        "completed_at": job.completed_at,
    }
