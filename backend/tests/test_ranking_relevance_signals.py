"""Task 7 regression tests for relevance ranking metadata."""

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from tests.conftest import _make_user


EXPECTED_WEIGHTS = {
    "trust": 0.25,
    "recency": 0.20,
    "topic_match": 0.35,
    "behavior": 0.20,
}


def _result(*, scalar=None, rows=None, scalar_one_or_none=None):
    r = MagicMock()
    r.scalar = MagicMock(return_value=scalar)
    r.all = MagicMock(return_value=rows or [])
    r.scalar_one_or_none = MagicMock(return_value=scalar_one_or_none)
    return r


@pytest.mark.asyncio
async def test_unseen_feed_relevance_returns_ranking_meta_weights():
    from app.api import articles as articles_api

    user = _make_user()
    user.onboarding_completed = True

    pref = SimpleNamespace(
        min_trust_score=None,
        blocked_source_ids=[],
        blocked_topics=[],
        preferred_topics=[],
        personalization_enabled=True,
        interest_embedding=None,
        topic_priorities={},
        preferred_source_ids=[],
    )

    db = AsyncMock()
    db.execute = AsyncMock(
        side_effect=[
            _result(rows=[]),  # bookmarks
            _result(scalar_one_or_none=pref),  # user preferences
            _result(rows=[]),  # subscriptions
            _result(scalar=0),  # total count
            _result(rows=[]),  # unseen rows
        ]
    )

    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(
            articles_api.seen_service,
            "get_seen_article_ids",
            AsyncMock(return_value=[]),
        )
        response = await articles_api.get_unseen_articles(
            limit=20,
            offset=0,
            trust_min=0.0,
            sort_by="relevance",
            sort_order="desc",
            source_id=None,
            topic=None,
            current_user=user,
            db=db,
        )

    assert response.ranking_meta is not None
    assert response.ranking_meta.get("weights") == EXPECTED_WEIGHTS
