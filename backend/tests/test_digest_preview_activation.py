import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from app.api import articles as articles_module
from app.api.deps import get_db, get_optional_user


class _Result:
    def __init__(self, rows):
        self._rows = rows

    def all(self):
        return self._rows


@pytest.mark.asyncio
async def test_guest_digest_preview_returns_curated_cards():
    app = FastAPI()
    app.include_router(articles_module.router, prefix="/api/v1/articles")

    article_id = uuid.uuid4()
    source_id = uuid.uuid4()
    article = SimpleNamespace(
        id=article_id,
        source_id=source_id,
        url="https://example.com/a1",
        title="AI market shifts",
        published_at=None,
        topics=["AI"],
        trust_score=0.91,
        metadata_={"extractive_summary": "Fallback summary"},
        is_deleted=False,
        status=None,
    )

    db = AsyncMock()
    db.execute = AsyncMock(
        side_effect=[
            _Result([(article, "Reuters")]),
            _Result([(article_id, "Model cost pressure drives repricing")]),
        ]
    )

    async def mock_db():
        yield db

    app.dependency_overrides[get_optional_user] = lambda: None
    app.dependency_overrides[get_db] = mock_db

    with patch("app.api.articles.check_guest_limit", AsyncMock()) as guest_limit:
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            response = await client.get(
                "/api/v1/articles/digest-preview?interest=AI&purpose=daily_work&limit=3"
            )

    assert response.status_code == 200
    body = response.json()
    assert body["interest"] == "AI"
    assert body["purpose"] == "daily_work"
    assert len(body["cards"]) == 1
    card = body["cards"][0]
    assert card["title"] == "AI market shifts"
    assert card["source_name"] == "Reuters"
    assert card["summary"] == "Model cost pressure drives repricing"
    assert card["topics"] == ["AI"]
    guest_limit.assert_awaited_once()


@pytest.mark.asyncio
async def test_digest_preview_falls_back_when_interest_has_no_results():
    app = FastAPI()
    app.include_router(articles_module.router, prefix="/api/v1/articles")

    article_id = uuid.uuid4()
    source_id = uuid.uuid4()
    article = SimpleNamespace(
        id=article_id,
        source_id=source_id,
        url="https://example.com/a2",
        title="Global policy updates",
        published_at=None,
        topics=["Politics"],
        trust_score=0.84,
        metadata_={"extractive_summary": "Policy fallback summary"},
        is_deleted=False,
        status=None,
    )

    db = AsyncMock()
    db.execute = AsyncMock(
        side_effect=[
            _Result([]),
            _Result([(article, "Financial Times")]),
            _Result([]),
        ]
    )

    async def mock_db():
        yield db

    app.dependency_overrides[get_optional_user] = lambda: None
    app.dependency_overrides[get_db] = mock_db

    with patch("app.api.articles.check_guest_limit", AsyncMock()):
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            response = await client.get(
                "/api/v1/articles/digest-preview?interest=NonExistingTopic&purpose=research&limit=3"
            )

    assert response.status_code == 200
    body = response.json()
    assert body["interest"] == "NonExistingTopic"
    assert body["purpose"] == "research"
    assert len(body["cards"]) == 1
    assert body["cards"][0]["source_name"] == "Financial Times"
    assert body["cards"][0]["summary"] == "Policy fallback summary"
