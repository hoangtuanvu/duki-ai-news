import uuid
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException

from app.api import newsforge as newsforge_api
from app.models.generation_job import JobStatus
from app.schemas.newsforge import GenerateRequest, ReviewRequest


@pytest.mark.asyncio
async def test_get_generation_job_rejects_invalid_uuid_without_db_call():
    db = AsyncMock()
    user = SimpleNamespace(id=uuid.uuid4(), is_admin=False)

    with pytest.raises(HTTPException) as exc:
        await newsforge_api.get_generation_job(
            job_id="not-a-uuid",
            current_user=user,
            db=db,
        )

    assert exc.value.status_code == 404
    assert exc.value.detail == "Generation job not found"
    db.execute.assert_not_called()


@pytest.mark.asyncio
async def test_review_modify_persists_draft_content():
    user_id = uuid.uuid4()
    job = SimpleNamespace(
        id=uuid.uuid4(),
        user_id=user_id,
        status=JobStatus.GENERATED,
        editor_id=None,
        draft="old draft",
        diff_from_draft=None,
    )

    result = MagicMock()
    result.scalar_one_or_none.return_value = job

    db = AsyncMock()
    db.execute = AsyncMock(return_value=result)

    current_user = SimpleNamespace(id=user_id, is_admin=False)
    body = ReviewRequest(action="modify", diff="  updated draft  ")

    payload = await newsforge_api.review_generation_job(
        job_id=str(job.id),
        body=body,
        current_user=current_user,
        db=db,
    )

    assert payload["status"] == JobStatus.IN_REVIEW.value
    assert job.status == JobStatus.IN_REVIEW
    assert job.editor_id == user_id
    assert job.draft == "updated draft"
    assert job.diff_from_draft == "updated draft"


@pytest.mark.asyncio
async def test_generate_draft_uses_only_visible_article_ids(monkeypatch):
    user_id = uuid.uuid4()
    requested_id = uuid.uuid4()
    visible_id = uuid.uuid4()

    body = GenerateRequest(
        prompt="Draft this story",
        source_article_ids=[str(requested_id)],
    )

    fake_job = SimpleNamespace(
        id=uuid.uuid4(),
        user_id=user_id,
        prompt=body.prompt,
        draft="draft",
        status=JobStatus.GENERATED,
        model="gpt-test",
        temperature=0.5,
        source_article_ids=[visible_id],
        ai_watermark="wm",
        created_at=datetime.now(timezone.utc),
        published_at=None,
    )

    visible_mock = AsyncMock(return_value=[visible_id])
    generate_mock = AsyncMock(return_value=fake_job)

    monkeypatch.setattr(newsforge_api, "_visible_article_ids_for_user", visible_mock)
    monkeypatch.setattr(newsforge_api.newsforge_service, "generate_draft", generate_mock)

    db = AsyncMock()
    db.flush = AsyncMock()
    current_user = SimpleNamespace(id=user_id, is_admin=False)

    response = await newsforge_api.generate_draft(
        body=body,
        current_user=current_user,
        db=db,
    )

    visible_mock.assert_awaited_once()
    generate_mock.assert_awaited_once_with(
        user_id=user_id,
        prompt="Draft this story",
        source_article_ids=[visible_id],
        db=db,
    )
    assert response.source_article_ids == [str(visible_id)]


@pytest.mark.asyncio
async def test_guest_generate_uses_global_visible_article_ids(monkeypatch):
    requested_id = uuid.uuid4()
    visible_id = uuid.uuid4()

    body = GenerateRequest(
        prompt="Guest prompt",
        source_article_ids=[str(requested_id)],
    )

    monkeypatch.setattr(newsforge_api, "check_guest_limit", AsyncMock(return_value=3))
    monkeypatch.setattr(newsforge_api, "_visible_article_ids_for_guest", AsyncMock(return_value=[visible_id]))
    monkeypatch.setattr(newsforge_api.newsforge_service, "_build_context", AsyncMock(return_value="ctx"))
    monkeypatch.setattr(newsforge_api.ai_service, "generate_draft", AsyncMock(return_value=("draft", {"tokens": 10})))

    db = AsyncMock()
    request = SimpleNamespace(headers={}, client=SimpleNamespace(host="127.0.0.1"))

    result = await newsforge_api.guest_generate_draft(body=body, request=request, db=db)

    assert result["draft"] == "draft"
    assert result["source_article_ids"] == [str(visible_id)]
