import uuid
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
import json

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


@pytest.mark.asyncio
async def test_summary_stream_returns_done_when_postprocess_fails(monkeypatch):
    article_id = uuid.uuid4()
    article = SimpleNamespace(id=article_id, plaintext="article body")

    db = AsyncMock()
    async def _execute_side_effect(*args, **kwargs):
        stmt = str(args[0]) if args else ""
        if "FROM summaries" in stmt:
            return _scalar_result(None)  # no cached summary
        if "FROM articles" in stmt:
            return _scalar_result(article)
        return _scalar_result(None)

    db.execute = AsyncMock(side_effect=_execute_side_effect)
    db.commit = AsyncMock()

    monkeypatch.setattr(articles_api, "check_guest_limit", AsyncMock(return_value=3))

    async def _fake_stream(*args, **kwargs):
        yield "hello "
        yield "world"

    monkeypatch.setattr(
        "app.services.ai_service.multi_angle_summary_stream", _fake_stream
    )

    fake_save_db = AsyncMock()
    fake_save_db.execute = AsyncMock()
    fake_save_db.commit = AsyncMock()

    class _FakeSessionCtx:
        async def __aenter__(self):
            return fake_save_db

        async def __aexit__(self, exc_type, exc, tb):
            return False

    monkeypatch.setattr("app.database.AsyncSessionLocal", lambda: _FakeSessionCtx())
    monkeypatch.setattr(
        articles_api,
        "_persist_summary",
        AsyncMock(side_effect=RuntimeError("persist failed")),
    )

    response = await articles_api.get_article_summary_stream(
        article_id=article_id,
        angle="summary",
        language="en",
        request=SimpleNamespace(headers={}, client=SimpleNamespace(host="127.0.0.1")),
        current_user=None,
        db=db,
    )

    sse_messages = []
    async for chunk in response.body_iterator:
        payload = chunk.decode() if isinstance(chunk, bytes) else chunk
        for line in payload.splitlines():
            if line.startswith("data: "):
                sse_messages.append(json.loads(line[6:]))

    assert any(msg.get("chunk") == "hello " for msg in sse_messages)
    assert any(msg.get("chunk") == "world" for msg in sse_messages)
    assert any(msg.get("done") is True for msg in sse_messages)
    assert not any("error" in msg for msg in sse_messages)
