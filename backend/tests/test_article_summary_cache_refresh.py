import uuid
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.api import articles as articles_api
from app.models.summary import SummaryAngle


def _scalar_result(value):
    result = MagicMock()
    result.scalar_one_or_none.return_value = value
    return result


@pytest.mark.asyncio
async def test_get_article_summary_returns_fresh_cache_without_regeneration(monkeypatch):
    article_id = uuid.uuid4()
    monkeypatch.setattr(articles_api.settings, "SUMMARY_CACHE_VERSION", "2026-03-test")
    monkeypatch.setattr(articles_api.settings, "OPENAI_MODEL", "gpt-4o-mini")

    cached = SimpleNamespace(
        id=uuid.uuid4(),
        article_id=article_id,
        angle=SummaryAngle.SUMMARY,
        language="vi",
        text="fresh cached summary",
        model="gpt-4o-mini",
        prompt_template="2026-03-test",
        confidence=0.92,
        source_offsets=[0, 1],
        created_at=datetime.now(timezone.utc),
    )

    db = AsyncMock()
    db.execute = AsyncMock(return_value=_scalar_result(cached))

    ai_call = AsyncMock(return_value=("new summary", [0]))
    monkeypatch.setattr("app.services.ai_service.multi_angle_summary", ai_call)

    response = await articles_api.get_article_summary(
        article_id=article_id,
        angle="summary",
        language="vi",
        request=SimpleNamespace(headers={}, client=SimpleNamespace(host="127.0.0.1")),
        current_user=None,
        db=db,
    )

    assert response.text == "fresh cached summary"
    ai_call.assert_not_awaited()


@pytest.mark.asyncio
async def test_get_article_summary_regenerates_when_cache_is_stale(monkeypatch):
    article_id = uuid.uuid4()
    monkeypatch.setattr(articles_api.settings, "SUMMARY_CACHE_VERSION", "2026-03-test")
    monkeypatch.setattr(articles_api.settings, "OPENAI_MODEL", "gpt-4o-mini")

    stale_cached = SimpleNamespace(
        id=uuid.uuid4(),
        article_id=article_id,
        angle=SummaryAngle.SUMMARY,
        language="vi",
        text="old summary",
        model="gpt-4-turbo",
        prompt_template="2025-12",
        confidence=0.65,
        source_offsets=[0],
        created_at=datetime.now(timezone.utc),
    )
    article = SimpleNamespace(id=article_id, plaintext="article body")

    db = AsyncMock()
    db.execute = AsyncMock(
        side_effect=[
            _scalar_result(stale_cached),
            _scalar_result(article),
        ]
    )
    db.delete = AsyncMock()
    db.flush = AsyncMock()

    monkeypatch.setattr(articles_api, "check_guest_limit", AsyncMock(return_value=3))
    ai_call = AsyncMock(return_value=("regenerated summary", [1, 2]))
    monkeypatch.setattr("app.services.ai_service.multi_angle_summary", ai_call)

    persisted = SimpleNamespace(
        id=uuid.uuid4(),
        article_id=article_id,
        angle=SummaryAngle.SUMMARY,
        text="regenerated summary",
        model="gpt-4o-mini",
        confidence=0.85,
        source_offsets=[1, 2],
        created_at=datetime.now(timezone.utc),
    )
    persist_mock = AsyncMock(return_value=persisted)
    monkeypatch.setattr(articles_api, "_persist_summary", persist_mock)

    response = await articles_api.get_article_summary(
        article_id=article_id,
        angle="summary",
        language="vi",
        request=SimpleNamespace(headers={}, client=SimpleNamespace(host="127.0.0.1")),
        current_user=None,
        db=db,
    )

    db.delete.assert_awaited_once_with(stale_cached)
    db.flush.assert_awaited_once()
    ai_call.assert_awaited_once()
    persist_mock.assert_awaited_once()
    assert response.text == "regenerated summary"
