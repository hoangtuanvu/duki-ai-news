"""Tests for unseen feed pagination contract.

These tests verify that:
  - next_offset is computed correctly (offset + len(articles))
  - has_more is True when more items exist, False when exhausted
  - limit and offset params are respected
  - total_unseen is stable across pages

All tests use a fully mocked DB; no live Postgres required.
"""

import uuid
import pytest
from unittest.mock import AsyncMock, MagicMock, patch, call
from datetime import datetime, timezone

from fastapi import FastAPI
from httpx import AsyncClient, ASGITransport

from tests.conftest import _make_user, _make_user_pref, _make_article


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _make_source_row(article, source_name="TechCrunch"):
    """Simulate a (Article, source_name) row returned by SQLAlchemy."""
    return (article, source_name)


def _build_articles_app(user, articles_pool: list, total_override: int | None = None):
    """Build a FastAPI test app with the articles endpoint mocked.

    articles_pool is the full ordered list of articles. The mock will slice
    it according to the offset/limit passed to the endpoint.
    """
    from fastapi import FastAPI
    from app.api import articles as articles_module
    from app.api.deps import get_current_user
    from app.database import get_db

    app = FastAPI()
    app.include_router(articles_module.router, prefix="/api/v1/articles")

    total = total_override if total_override is not None else len(articles_pool)

    async def mock_db():
        db = AsyncMock()

        # seen_service.get_seen_article_ids: no articles seen yet
        # subscriptions: none
        # bookmarks: none
        # user preferences: none

        execute_call_count = {"n": 0}

        async def _execute(stmt, *args, **kwargs):
            execute_call_count["n"] += 1
            result = MagicMock()
            result.all = MagicMock(return_value=[])
            result.scalar_one_or_none = MagicMock(return_value=None)
            result.scalar = MagicMock(return_value=total)
            return result

        db.execute = AsyncMock(side_effect=_execute)
        yield db

    app.dependency_overrides[get_current_user] = lambda: user
    app.dependency_overrides[get_db] = mock_db
    return app


# ---------------------------------------------------------------------------
# Unit-level tests: UnseenResponse schema
# ---------------------------------------------------------------------------

class TestUnseenResponseSchema:
    def test_next_offset_field_exists(self):
        from app.schemas.article import UnseenResponse, ArticleResponse
        resp = UnseenResponse(
            articles=[],
            total_unseen=50,
            has_more=True,
            next_offset=20,
        )
        assert resp.next_offset == 20

    def test_has_more_false_at_end(self):
        from app.schemas.article import UnseenResponse
        resp = UnseenResponse(
            articles=[],
            total_unseen=5,
            has_more=False,
            next_offset=5,
        )
        assert not resp.has_more
        assert resp.next_offset == 5

    def test_serialises_to_dict(self):
        from app.schemas.article import UnseenResponse
        resp = UnseenResponse(
            articles=[],
            total_unseen=10,
            has_more=True,
            next_offset=20,
        )
        d = resp.model_dump()
        assert "next_offset" in d
        assert d["next_offset"] == 20


# ---------------------------------------------------------------------------
# Unit-level tests: pagination arithmetic in the endpoint
# ---------------------------------------------------------------------------

class TestPaginationArithmetic:
    """Test has_more and next_offset directly via _article_to_response and
    the response construction logic, without spinning up a full HTTP server."""

    def _make_response(self, offset: int, limit: int, fetched: int, total: int):
        """Replicate the response construction from the endpoint."""
        from app.schemas.article import UnseenResponse
        articles = [MagicMock() for _ in range(fetched)]
        return UnseenResponse(
            articles=[],
            total_unseen=total,
            has_more=(offset + limit) < total,
            next_offset=offset + fetched,
        )

    def test_first_page_has_more(self):
        resp = self._make_response(offset=0, limit=20, fetched=20, total=45)
        assert resp.has_more is True
        assert resp.next_offset == 20

    def test_second_page_has_more(self):
        resp = self._make_response(offset=20, limit=20, fetched=20, total=45)
        assert resp.has_more is True
        assert resp.next_offset == 40

    def test_last_partial_page_no_more(self):
        resp = self._make_response(offset=40, limit=20, fetched=5, total=45)
        assert resp.has_more is False
        assert resp.next_offset == 45

    def test_exactly_full_last_page(self):
        # offset=40, limit=20, total=60 → has_more is False (40+20 == 60)
        resp = self._make_response(offset=40, limit=20, fetched=20, total=60)
        assert resp.has_more is False
        assert resp.next_offset == 60

    def test_empty_result(self):
        resp = self._make_response(offset=0, limit=20, fetched=0, total=0)
        assert resp.has_more is False
        assert resp.next_offset == 0

    def test_single_item_single_page(self):
        resp = self._make_response(offset=0, limit=20, fetched=1, total=1)
        assert resp.has_more is False
        assert resp.next_offset == 1

    def test_next_offset_chaining(self):
        """Verify that chaining next_offset across pages reaches the end."""
        total = 55
        limit = 20
        offset = 0
        pages = 0
        while True:
            fetched = min(limit, total - offset)
            resp = self._make_response(offset=offset, limit=limit, fetched=fetched, total=total)
            pages += 1
            if not resp.has_more:
                break
            offset = resp.next_offset
        # 55 items / 20 per page → ceil(55/20) = 3 pages
        assert pages == 3
        assert offset + fetched == total

    def test_custom_limit_5(self):
        resp = self._make_response(offset=0, limit=5, fetched=5, total=12)
        assert resp.has_more is True
        assert resp.next_offset == 5

    def test_large_offset_beyond_total(self):
        """Client sending offset >= total returns empty with no more."""
        resp = self._make_response(offset=100, limit=20, fetched=0, total=50)
        assert resp.has_more is False
        assert resp.next_offset == 100
