import uuid
from unittest.mock import AsyncMock

import pytest

from app.models.source import Source
from app.services import ingestion_service


class _ScalarResult:
    def __init__(self, value):
        self._value = value

    def scalar(self):
        return self._value


@pytest.mark.asyncio
async def test_ingest_source_skips_when_lock_not_acquired(monkeypatch):
    source = Source(
        id=uuid.uuid4(),
        url="https://example.com",
        feed_url="https://example.com/feed.xml",
        error_count=0,
    )

    db = AsyncMock()
    db.execute = AsyncMock(return_value=_ScalarResult(False))

    async def _unexpected_run_spider(*_args, **_kwargs):
        raise AssertionError(
            "run_spider should not be called when lock is not acquired"
        )

    monkeypatch.setattr(ingestion_service, "run_spider", _unexpected_run_spider)

    articles = await ingestion_service.ingest_source(source, db)

    assert articles == []
    assert db.execute.await_count == 1


@pytest.mark.asyncio
async def test_ingest_source_continues_when_lock_acquired(monkeypatch):
    source = Source(
        id=uuid.uuid4(),
        url="https://example.com",
        feed_url="https://example.com/feed.xml",
        error_count=0,
    )

    db = AsyncMock()
    db.execute = AsyncMock(return_value=_ScalarResult(True))

    async def _fake_run_spider(*_args, **_kwargs):
        return []

    monkeypatch.setattr(ingestion_service, "run_spider", _fake_run_spider)

    articles = await ingestion_service.ingest_source(source, db)

    assert articles == []
    assert source.last_fetched_at is not None
    assert source.error_count == 1
