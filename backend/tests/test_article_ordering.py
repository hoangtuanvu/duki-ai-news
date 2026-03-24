"""Regression tests for article date sorting order clauses."""

from unittest.mock import AsyncMock, MagicMock

import pytest

from tests.conftest import _make_user


def _result(*, scalar=None, rows=None, scalar_one_or_none=None):
    r = MagicMock()
    r.scalar = MagicMock(return_value=scalar)
    r.all = MagicMock(return_value=rows or [])
    r.scalar_one_or_none = MagicMock(return_value=scalar_one_or_none)
    return r


@pytest.mark.asyncio
async def test_unseen_date_sort_uses_published_fallback_and_stable_tiebreaker():
    from app.api import articles as articles_api

    user = _make_user()
    user.onboarding_completed = True

    db = AsyncMock()
    db.execute = AsyncMock(
        side_effect=[
            _result(rows=[]),  # bookmarks
            _result(scalar_one_or_none=None),  # user preferences
            _result(rows=[]),  # subscriptions
            _result(scalar=0),  # total count
            _result(rows=[]),  # unseen rows
        ]
    )

    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(articles_api.seen_service, "get_seen_article_ids", AsyncMock(return_value=[]))
        await articles_api.get_unseen_articles(
            limit=20,
            offset=0,
            trust_min=0.0,
            sort_by="date",
            sort_order="desc",
            source_id=None,
            topic=None,
            current_user=user,
            db=db,
        )

    stmt = db.execute.call_args_list[-1].args[0]
    order_sql = " ".join(str(c).lower() for c in stmt._order_by_clauses)
    assert "coalesce" in order_sql
    assert "published_at" in order_sql
    assert "ingested_at" in order_sql
    assert "articles.id" in order_sql


@pytest.mark.asyncio
async def test_public_date_sort_uses_published_fallback_and_stable_tiebreaker():
    from app.api import public as public_api

    db = AsyncMock()
    db.execute = AsyncMock(
        side_effect=[
            _result(scalar=0),  # total count
            _result(rows=[]),  # result rows
        ]
    )

    await public_api.get_public_articles(
        limit=20,
        offset=0,
        sort_by="date",
        sort_order="desc",
        topic=None,
        source_id=None,
        db=db,
    )

    stmt = db.execute.call_args_list[-1].args[0]
    order_sql = " ".join(str(c).lower() for c in stmt._order_by_clauses)
    assert "coalesce" in order_sql
    assert "published_at" in order_sql
    assert "ingested_at" in order_sql
    assert "articles.id" in order_sql
