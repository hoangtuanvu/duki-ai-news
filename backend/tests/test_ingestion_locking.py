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


@pytest.mark.asyncio
async def test_ingest_source_autodiscovers_when_feed_url_trailing_slash_diff(
    monkeypatch,
):
    source = Source(
        id=uuid.uuid4(),
        url="https://techfundingnews.com",
        feed_url="https://techfundingnews.com/",
        error_count=0,
    )

    db = AsyncMock()
    db.execute = AsyncMock(return_value=_ScalarResult(True))

    call_order: list[str] = []

    async def _fake_run_spider(spider_cls, **kwargs):
        name = spider_cls.__name__
        call_order.append(name)
        # Force all fetch paths to return no items; we only verify fallback flow.
        return []

    discover_mock = AsyncMock(return_value="https://techfundingnews.com/feed/")

    monkeypatch.setattr(ingestion_service, "run_spider", _fake_run_spider)
    monkeypatch.setattr(ingestion_service, "_discover_feed_url", discover_mock)

    articles = await ingestion_service.ingest_source(source, db)

    assert articles == []
    discover_mock.assert_awaited_once_with("https://techfundingnews.com")
    assert source.feed_url == "https://techfundingnews.com/feed/"
    assert call_order == ["NewsFeedSpider", "NewsFeedSpider", "SiteArticlesSpider"]
