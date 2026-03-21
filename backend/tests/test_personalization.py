"""Unit tests for personalization service and API endpoints."""

import uuid
import pytest
import pytest_asyncio
from unittest.mock import AsyncMock, MagicMock, patch

from tests.conftest import _make_article, _make_user_pref


# ===========================================================================
# Unit tests: _build_recommendation_reasons helper
# ===========================================================================

from app.api.articles import _build_recommendation_reasons


class TestBuildRecommendationReasons:
    """Pure unit tests — no DB required."""

    def _article(self, topics=None, trust_score=0.8, embedding=None, source_id=None):
        return _make_article(
            source_id=source_id,
            topics=topics or ["AI", "Technology"],
            trust_score=trust_score,
            embedding=embedding,
        )

    def test_personalization_disabled_returns_fresh_story(self):
        pref = _make_user_pref(personalization_enabled=False)
        article = self._article()
        reasons = _build_recommendation_reasons(article, pref, 0.0, False)
        assert reasons == ["Fresh unseen story"]

    def test_no_pref_returns_fresh_story(self):
        reasons = _build_recommendation_reasons(self._article(), None, 0.0, False)
        assert reasons == ["Fresh unseen story"]

    def test_topic_match_returned(self):
        pref = _make_user_pref(preferred_topics=["AI", "Finance"])
        article = self._article(topics=["AI", "Technology"])
        reasons = _build_recommendation_reasons(article, pref, 0.0, False)
        assert any("AI" in r for r in reasons)

    def test_preferred_source_returned(self):
        source_id = uuid.uuid4()
        pref = _make_user_pref(preferred_source_ids=[source_id])
        article = self._article(source_id=source_id)
        reasons = _build_recommendation_reasons(article, pref, 0.0, False)
        assert any("source you prefer" in r for r in reasons)

    def test_high_trust_returned_when_above_threshold(self):
        pref = _make_user_pref(preferred_topics=[])
        article = self._article(trust_score=0.9)
        reasons = _build_recommendation_reasons(article, pref, 0.0, False)
        assert any("trust" in r.lower() for r in reasons)

    def test_high_trust_not_returned_below_threshold(self):
        pref = _make_user_pref(preferred_topics=[])
        article = self._article(trust_score=0.5)
        reasons = _build_recommendation_reasons(article, pref, 0.0, False)
        assert not any("trust" in r.lower() for r in reasons)

    def test_embedding_similarity_returned_when_use_relevance(self):
        pref = _make_user_pref(preferred_topics=[])
        article = self._article(embedding=[0.1] * 1536)
        reasons = _build_recommendation_reasons(article, pref, 0.0, True)
        assert any("engaged" in r.lower() for r in reasons)

    def test_fallback_reason_when_no_match(self):
        pref = _make_user_pref(preferred_topics=["Finance"])
        article = self._article(topics=["Sports"], trust_score=0.5)
        reasons = _build_recommendation_reasons(article, pref, 0.0, False)
        assert len(reasons) >= 1

    def test_max_two_reasons_returned(self):
        source_id = uuid.uuid4()
        pref = _make_user_pref(preferred_topics=["AI", "Technology"], preferred_source_ids=[source_id])
        article = self._article(topics=["AI", "Technology"], trust_score=0.95, source_id=source_id, embedding=[0.1] * 1536)
        reasons = _build_recommendation_reasons(article, pref, 0.0, True)
        assert len(reasons) <= 2


# ===========================================================================
# Unit tests: personalization_service.update_interest_embedding
# ===========================================================================

@pytest.mark.asyncio
async def test_update_interest_embedding_first_article():
    """First article sets embedding directly."""
    from app.services.personalization_service import update_interest_embedding

    article = _make_article(embedding=[0.5] * 1536)
    pref = _make_user_pref(embedding_sample_count=0, interest_embedding=None)

    db = AsyncMock()
    db.execute = AsyncMock(return_value=MagicMock(scalar_one_or_none=MagicMock(return_value=pref)))
    db.add = MagicMock()
    db.flush = AsyncMock()

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        await update_interest_embedding(pref.user_id, article, db)

    assert pref.interest_embedding == [0.5] * 1536
    assert pref.embedding_sample_count == 1


@pytest.mark.asyncio
async def test_update_interest_embedding_ema_blending():
    """EMA blends existing embedding with new article."""
    from app.services.personalization_service import update_interest_embedding

    article = _make_article(embedding=[1.0] * 1536)
    pref = _make_user_pref(embedding_sample_count=10, interest_embedding=[0.0] * 1536)

    db = AsyncMock()
    db.flush = AsyncMock()

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        await update_interest_embedding(pref.user_id, article, db)

    # alpha = max(0.05, 1/(10+1)) = 1/11 ≈ 0.0909
    # new_emb = (1-alpha)*0 + alpha*1 = alpha ≈ 0.0909
    expected_alpha = max(0.05, 1.0 / 11)
    assert abs(pref.interest_embedding[0] - expected_alpha) < 1e-6
    assert pref.embedding_sample_count == 11


@pytest.mark.asyncio
async def test_update_interest_embedding_skipped_if_no_embedding():
    """Articles without embedding are skipped gracefully."""
    from app.services.personalization_service import update_interest_embedding

    article = _make_article(embedding=None)
    pref = _make_user_pref(embedding_sample_count=0, interest_embedding=None)

    db = AsyncMock()
    db.flush = AsyncMock()

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        await update_interest_embedding(pref.user_id, article, db)

    # Nothing should have changed
    assert pref.interest_embedding is None
    assert pref.embedding_sample_count == 0


# ===========================================================================
# Integration-style tests: personalization API endpoints
# (use FastAPI test client backed by fully mocked DB + auth)
# ===========================================================================

def _build_app_with_mocks(current_user, pref, article=None):
    """Build a minimal FastAPI app with mocked dependencies for testing."""
    from fastapi import FastAPI
    from app.api import personalization as pers_module
    from app.api.deps import get_current_user
    from app.database import get_db

    app = FastAPI()
    app.include_router(pers_module.router, prefix="/api/v1/personalization")

    async def mock_db():
        db = AsyncMock()
        db.flush = AsyncMock()
        db.commit = AsyncMock()
        db.execute = AsyncMock()
        # Default: article lookup returns the provided article (or None)
        result_mock = MagicMock()
        result_mock.scalar_one_or_none = MagicMock(return_value=article)
        db.execute.return_value = result_mock
        yield db

    app.dependency_overrides[get_current_user] = lambda: current_user
    app.dependency_overrides[get_db] = mock_db
    return app


@pytest.mark.asyncio
async def test_feedback_more_like_this():
    """more_like_this promotes source + topics and updates embedding."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    source_id = uuid.uuid4()
    article = _make_article(source_id=source_id, topics=["AI", "Finance"], embedding=[0.1] * 1536)
    pref = _make_user_pref(user_id=user.id)

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)), \
         patch("app.services.personalization_service.update_interest_embedding", AsyncMock()):
        app = _build_app_with_mocks(user, pref, article)
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/personalization/feedback",
                json={"article_id": str(article.id), "action": "more_like_this"},
            )

    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert data["action"] == "more_like_this"
    assert "source_promoted" in data["applied_changes"]
    assert "topics_promoted" in data["applied_changes"]
    assert "interest_embedding_updated" in data["applied_changes"]


@pytest.mark.asyncio
async def test_feedback_less_like_this_blocks_topics():
    """less_like_this adds article topics to blocked_topics."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    article = _make_article(topics=["Politics", "Government"])
    pref = _make_user_pref(user_id=user.id)

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        app = _build_app_with_mocks(user, pref, article)
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/personalization/feedback",
                json={"article_id": str(article.id), "action": "less_like_this"},
            )

    assert resp.status_code == 200
    data = resp.json()
    assert data["action"] == "less_like_this"
    assert "topics_blocked" in data["applied_changes"]
    for topic in ["Politics", "Government"]:
        assert topic in pref.blocked_topics


@pytest.mark.asyncio
async def test_feedback_hide_source_blocks_source():
    """hide_source adds source_id to blocked_source_ids."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    source_id = uuid.uuid4()
    article = _make_article(source_id=source_id, topics=[])
    pref = _make_user_pref(user_id=user.id)

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        app = _build_app_with_mocks(user, pref, article)
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/personalization/feedback",
                json={"article_id": str(article.id), "action": "hide_source"},
            )

    assert resp.status_code == 200
    data = resp.json()
    assert "source_hidden" in data["applied_changes"]
    assert source_id in pref.blocked_source_ids


@pytest.mark.asyncio
async def test_feedback_invalid_action_returns_422():
    """Unknown action values should be rejected by Pydantic validation."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    article = _make_article()
    pref = _make_user_pref(user_id=user.id)

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        app = _build_app_with_mocks(user, pref, article)
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/personalization/feedback",
                json={"article_id": str(article.id), "action": "spam_me"},
            )

    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_feedback_unknown_article_returns_404():
    """Feedback for a non-existent article should return 404."""
    from httpx import AsyncClient, ASGITransport
    from fastapi import FastAPI
    from app.api import personalization as pers_module
    from app.api.deps import get_current_user
    from app.database import get_db

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id)

    # Article lookup returns None
    app = _build_app_with_mocks(user, pref, article=None)

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/personalization/feedback",
                json={"article_id": str(uuid.uuid4()), "action": "more_like_this"},
            )

    assert resp.status_code == 404


@pytest.mark.asyncio
async def test_feedback_invalid_uuid_returns_400():
    """Malformed article_id UUID should return 400."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id)
    app = _build_app_with_mocks(user, pref, article=None)

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/personalization/feedback",
                json={"article_id": "not-a-uuid", "action": "more_like_this"},
            )

    assert resp.status_code == 400


@pytest.mark.asyncio
async def test_get_preferences_returns_defaults():
    """GET /preferences returns the user's stored preferences."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(
        user_id=user.id,
        preferred_topics=["AI", "Finance"],
        blocked_topics=["Sports"],
        personalization_enabled=True,
        min_trust_score=0.5,
    )

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        app = _build_app_with_mocks(user, pref)
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.get("/api/v1/personalization/preferences")

    assert resp.status_code == 200
    data = resp.json()
    assert "AI" in data["preferred_topics"]
    assert "Sports" in data["blocked_topics"]
    assert data["personalization_enabled"] is True
    assert abs(data["min_trust_score"] - 0.5) < 0.01


@pytest.mark.asyncio
async def test_update_preferences_applies_changes():
    """PUT /preferences updates topic lists correctly."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id, preferred_topics=["AI"])

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        app = _build_app_with_mocks(user, pref)
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.put(
                "/api/v1/personalization/preferences",
                json={"preferred_topics": ["AI", "Climate", "Space"]},
            )

    assert resp.status_code == 200
    assert pref.preferred_topics == ["AI", "Climate", "Space"]


@pytest.mark.asyncio
async def test_get_preferences_includes_topic_priorities():
    """GET /preferences returns topic priority map for interests hub."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id, topic_priorities={"AI": 3, "Finance": 1})

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        app = _build_app_with_mocks(user, pref)
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.get("/api/v1/personalization/preferences")

    assert resp.status_code == 200
    assert resp.json()["topic_priorities"] == {"AI": 3, "Finance": 1}


@pytest.mark.asyncio
async def test_update_preferences_normalizes_topic_priorities():
    """PUT /preferences clamps topic priorities into 1..3."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id)

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        app = _build_app_with_mocks(user, pref)
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.put(
                "/api/v1/personalization/preferences",
                json={"topic_priorities": {"AI": 9, "Finance": 0, "Climate": 2}},
            )

    assert resp.status_code == 200
    assert pref.topic_priorities == {"AI": 3, "Finance": 1, "Climate": 2}


@pytest.mark.asyncio
async def test_dwell_time_short_not_update_embedding():
    """Dwell time < 10s should NOT update interest embedding."""
    from httpx import AsyncClient, ASGITransport
    from fastapi import FastAPI
    from app.api import personalization as pers_module
    from app.api.deps import get_current_user
    from app.database import get_db

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id)
    seen_mock = MagicMock()
    seen_mock.dwell_seconds = None

    db = AsyncMock()
    db.flush = AsyncMock()
    seen_result = MagicMock()
    seen_result.scalar_one_or_none = MagicMock(return_value=seen_mock)
    db.execute = AsyncMock(return_value=seen_result)

    app = FastAPI()
    app.include_router(pers_module.router, prefix="/api/v1/personalization")
    app.dependency_overrides[get_current_user] = lambda: user
    app.dependency_overrides[get_db] = lambda: db

    update_called = []
    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)), \
         patch("app.services.personalization_service.update_interest_embedding",
               AsyncMock(side_effect=lambda *a, **k: update_called.append(True))):
        from httpx import AsyncClient, ASGITransport
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/personalization/dwell",
                json={"article_id": str(uuid.uuid4()), "dwell_seconds": 5},
            )

    assert resp.status_code == 200
    assert update_called == []  # embedding should NOT be updated for <10s dwell


@pytest.mark.asyncio
async def test_suggested_topics_uses_chat_messages_signal():
    """Suggested topics should include inferred topics from recent user questions."""
    from httpx import AsyncClient, ASGITransport
    from fastapi import FastAPI
    from app.api import personalization as pers_module
    from app.api.deps import get_current_user
    from app.database import get_db

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id, preferred_topics=[], blocked_topics=[])

    db = AsyncMock()
    topic_rows = MagicMock()
    topic_rows.all = MagicMock(return_value=[])
    chat_rows = MagicMock()
    chat_rows.all = MagicMock(return_value=[("Any new AI chip war updates?",)])
    db.execute = AsyncMock(side_effect=[topic_rows, chat_rows])

    app = FastAPI()
    app.include_router(pers_module.router, prefix="/api/v1/personalization")
    app.dependency_overrides[get_current_user] = lambda: user
    app.dependency_overrides[get_db] = lambda: db

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.get("/api/v1/personalization/suggested-topics")

    assert resp.status_code == 200
    suggestions = resp.json()["suggestions"]
    assert any(item["topic"] == "AI" for item in suggestions)


@pytest.mark.asyncio
async def test_dwell_time_long_updates_embedding():
    """Dwell time >= 10s SHOULD update interest embedding."""
    from httpx import AsyncClient, ASGITransport
    from fastapi import FastAPI
    from app.api import personalization as pers_module
    from app.api.deps import get_current_user
    from app.database import get_db

    user = MagicMock()
    user.id = uuid.uuid4()
    article = _make_article(embedding=[0.5] * 1536)
    pref = _make_user_pref(user_id=user.id)

    seen_mock = MagicMock()
    seen_mock.dwell_seconds = None

    db = AsyncMock()
    db.flush = AsyncMock()

    # First execute call = seen lookup, second = article lookup
    seen_result = MagicMock()
    seen_result.scalar_one_or_none = MagicMock(return_value=seen_mock)
    art_result = MagicMock()
    art_result.scalar_one_or_none = MagicMock(return_value=article)
    db.execute = AsyncMock(side_effect=[seen_result, art_result])

    app = FastAPI()
    app.include_router(pers_module.router, prefix="/api/v1/personalization")
    app.dependency_overrides[get_current_user] = lambda: user
    app.dependency_overrides[get_db] = lambda: db

    update_called = []

    async def record_update(*a, **k):
        update_called.append(True)

    with patch("app.services.personalization_service.update_interest_embedding", record_update):
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/personalization/dwell",
                json={"article_id": str(article.id), "dwell_seconds": 30},
            )

    assert resp.status_code == 200
    assert update_called == [True]


# ===========================================================================
# Reading Preferences — GET & PUT round-trip tests
# ===========================================================================


@pytest.mark.asyncio
async def test_get_preferences_returns_reading_prefs():
    """GET /preferences includes all reading preference fields with defaults."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id)

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        app = _build_app_with_mocks(user, pref)
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.get("/api/v1/personalization/preferences")

    assert resp.status_code == 200
    data = resp.json()
    assert data["font_size"] == "medium"
    assert data["content_density"] == "comfortable"
    assert data["feed_layout"] == "card"
    assert data["auto_mark_read_seconds"] == 0
    assert data["summary_length_pref"] == "standard"
    assert data["highlight_keywords"] == []
    assert data["daily_reading_goal"] == 0


@pytest.mark.asyncio
async def test_update_font_size():
    """PUT /preferences updates font_size correctly."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id)

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        app = _build_app_with_mocks(user, pref)
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.put(
                "/api/v1/personalization/preferences",
                json={"font_size": "large"},
            )

    assert resp.status_code == 200
    assert pref.font_size == "large"
    assert resp.json()["font_size"] == "large"


@pytest.mark.asyncio
async def test_update_content_density():
    """PUT /preferences updates content_density correctly."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id)

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        app = _build_app_with_mocks(user, pref)
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.put(
                "/api/v1/personalization/preferences",
                json={"content_density": "compact"},
            )

    assert resp.status_code == 200
    assert pref.content_density == "compact"


@pytest.mark.asyncio
async def test_update_feed_layout():
    """PUT /preferences updates feed_layout correctly."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id)

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        app = _build_app_with_mocks(user, pref)
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.put(
                "/api/v1/personalization/preferences",
                json={"feed_layout": "magazine"},
            )

    assert resp.status_code == 200
    assert pref.feed_layout == "magazine"


@pytest.mark.asyncio
async def test_update_auto_mark_read_seconds():
    """PUT /preferences updates auto_mark_read_seconds correctly."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id)

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        app = _build_app_with_mocks(user, pref)
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.put(
                "/api/v1/personalization/preferences",
                json={"auto_mark_read_seconds": 5},
            )

    assert resp.status_code == 200
    assert pref.auto_mark_read_seconds == 5


@pytest.mark.asyncio
async def test_update_summary_length_pref():
    """PUT /preferences updates summary_length_pref correctly."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id)

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        app = _build_app_with_mocks(user, pref)
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.put(
                "/api/v1/personalization/preferences",
                json={"summary_length_pref": "detailed"},
            )

    assert resp.status_code == 200
    assert pref.summary_length_pref == "detailed"


@pytest.mark.asyncio
async def test_update_highlight_keywords():
    """PUT /preferences updates highlight_keywords and caps at 20."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id)

    keywords = [f"kw{i}" for i in range(25)]  # 25 keywords, should be capped at 20

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        app = _build_app_with_mocks(user, pref)
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.put(
                "/api/v1/personalization/preferences",
                json={"highlight_keywords": keywords},
            )

    assert resp.status_code == 200
    assert len(pref.highlight_keywords) == 20  # capped


@pytest.mark.asyncio
async def test_update_daily_reading_goal():
    """PUT /preferences updates daily_reading_goal correctly."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id)

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        app = _build_app_with_mocks(user, pref)
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.put(
                "/api/v1/personalization/preferences",
                json={"daily_reading_goal": 10},
            )

    assert resp.status_code == 200
    assert pref.daily_reading_goal == 10


@pytest.mark.asyncio
async def test_update_multiple_reading_prefs_at_once():
    """PUT /preferences can update multiple reading prefs in one call."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id)

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        app = _build_app_with_mocks(user, pref)
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.put(
                "/api/v1/personalization/preferences",
                json={
                    "font_size": "small",
                    "content_density": "spacious",
                    "feed_layout": "list",
                    "auto_mark_read_seconds": 10,
                    "summary_length_pref": "brief",
                    "highlight_keywords": ["ai", "climate"],
                    "daily_reading_goal": 5,
                },
            )

    assert resp.status_code == 200
    assert pref.font_size == "small"
    assert pref.content_density == "spacious"
    assert pref.feed_layout == "list"
    assert pref.auto_mark_read_seconds == 10
    assert pref.summary_length_pref == "brief"
    assert pref.highlight_keywords == ["ai", "climate"]
    assert pref.daily_reading_goal == 5
    data = resp.json()
    assert data["font_size"] == "small"
    assert data["content_density"] == "spacious"
    assert data["feed_layout"] == "list"


@pytest.mark.asyncio
async def test_update_auto_mark_read_rejects_negative():
    """auto_mark_read_seconds < 0 should be rejected by validation."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id)

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        app = _build_app_with_mocks(user, pref)
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.put(
                "/api/v1/personalization/preferences",
                json={"auto_mark_read_seconds": -1},
            )

    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_update_daily_goal_rejects_negative():
    """daily_reading_goal < 0 should be rejected by validation."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id)

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        app = _build_app_with_mocks(user, pref)
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.put(
                "/api/v1/personalization/preferences",
                json={"daily_reading_goal": -5},
            )

    assert resp.status_code == 422


# ===========================================================================
# Suggested Sources endpoint tests
# ===========================================================================


def _make_redis_mock():
    """Return an async Redis mock that simulates a cold cache."""
    r = AsyncMock()
    r.get = AsyncMock(return_value=None)
    r.set = AsyncMock(return_value=True)
    return r


def _build_app_for_suggested_sources(user, pref, execute_side_effects):
    """Minimal FastAPI app with per-call db.execute side-effects for testing."""
    from fastapi import FastAPI
    from app.api import personalization as pers_module
    from app.api.deps import get_current_user
    from app.database import get_db

    app = FastAPI()
    app.include_router(pers_module.router, prefix="/api/v1/personalization")

    async def mock_db():
        db = AsyncMock()
        db.flush = AsyncMock()
        db.execute = AsyncMock(side_effect=execute_side_effects)
        yield db

    app.dependency_overrides[get_current_user] = lambda: user
    app.dependency_overrides[get_db] = mock_db
    return app


def _execute_result(rows):
    """Build a mock db.execute result whose .all() returns *rows*."""
    m = MagicMock()
    m.all = MagicMock(return_value=rows)
    return m


@pytest.mark.asyncio
async def test_suggested_sources_empty_history():
    """User with no reading history gets empty suggestions immediately."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id)
    redis_mock = _make_redis_mock()

    topics_result = _execute_result([])  # no seen articles → empty topic counter

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)), \
         patch("app.services.seen_service.get_redis", AsyncMock(return_value=redis_mock)):
        app = _build_app_for_suggested_sources(user, pref, [topics_result])
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.get("/api/v1/personalization/suggested-sources")

    assert resp.status_code == 200
    data = resp.json()
    assert data["suggestions"] == []
    assert data["based_on_topics"] == []


@pytest.mark.asyncio
async def test_suggested_sources_returns_topic_matches():
    """Sources covering the user's top topics appear in suggestions."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    source_id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id)
    redis_mock = _make_redis_mock()

    # 3 seen articles mentioning AI → top topic is "AI"
    topics_result = _execute_result([
        (["AI", "Technology"],),
        (["AI"],),
        (["AI", "Finance"],),
    ])
    seen_sources_result = _execute_result([])  # no previously-read sources
    # Two candidate articles from source_id covering "AI"
    candidate_result = _execute_result([
        (source_id, ["AI", "Technology"], "TechCrunch", "https://techcrunch.com", 0.9),
        (source_id, ["AI"], "TechCrunch", "https://techcrunch.com", 0.9),
    ])

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)), \
         patch("app.services.seen_service.get_redis", AsyncMock(return_value=redis_mock)):
        app = _build_app_for_suggested_sources(user, pref, [topics_result, seen_sources_result, candidate_result])
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.get("/api/v1/personalization/suggested-sources")

    assert resp.status_code == 200
    data = resp.json()
    assert len(data["suggestions"]) == 1
    suggestion = data["suggestions"][0]
    assert suggestion["url"] == "https://techcrunch.com"
    assert "AI" in suggestion["matched_topics"]
    assert suggestion["article_count"] == 2
    assert "AI" in data["based_on_topics"]


@pytest.mark.asyncio
async def test_suggested_sources_excludes_followed_sources():
    """Sources already in preferred_source_ids are excluded from suggestions."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    followed_id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id, preferred_source_ids=[followed_id])
    redis_mock = _make_redis_mock()

    topics_result = _execute_result([(["AI"],), (["AI"],), (["AI"],)])
    seen_sources_result = _execute_result([])
    # Candidate query returns zero rows because notin_ filter excluded them
    candidate_result = _execute_result([])

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)), \
         patch("app.services.seen_service.get_redis", AsyncMock(return_value=redis_mock)):
        app = _build_app_for_suggested_sources(user, pref, [topics_result, seen_sources_result, candidate_result])
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.get("/api/v1/personalization/suggested-sources")

    assert resp.status_code == 200
    assert resp.json()["suggestions"] == []


@pytest.mark.asyncio
async def test_suggested_sources_min_article_threshold():
    """Sources with fewer than 2 matching articles are filtered out."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    source_id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id)
    redis_mock = _make_redis_mock()

    topics_result = _execute_result([(["AI"],), (["AI"],), (["AI"],)])
    seen_sources_result = _execute_result([])
    # Only 1 matching article — below the 2-article minimum
    candidate_result = _execute_result([
        (source_id, ["AI"], "Wired", "https://wired.com", 0.8),
    ])

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)), \
         patch("app.services.seen_service.get_redis", AsyncMock(return_value=redis_mock)):
        app = _build_app_for_suggested_sources(user, pref, [topics_result, seen_sources_result, candidate_result])
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.get("/api/v1/personalization/suggested-sources")

    assert resp.status_code == 200
    assert resp.json()["suggestions"] == []


@pytest.mark.asyncio
async def test_suggested_sources_limit_param():
    """limit query param is respected."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id)
    redis_mock = _make_redis_mock()

    topics_result = _execute_result([(["AI"],), (["AI"],), (["AI"],)])
    seen_sources_result = _execute_result([])
    # 5 candidate sources, each with 2 matching articles
    candidates = []
    for i in range(5):
        sid = uuid.uuid4()
        candidates.extend([
            (sid, ["AI"], f"Source{i}", f"https://source{i}.com", 0.8),
            (sid, ["AI"], f"Source{i}", f"https://source{i}.com", 0.8),
        ])
    candidate_result = _execute_result(candidates)

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)), \
         patch("app.services.seen_service.get_redis", AsyncMock(return_value=redis_mock)):
        app = _build_app_for_suggested_sources(user, pref, [topics_result, seen_sources_result, candidate_result])
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.get("/api/v1/personalization/suggested-sources?limit=3")

    assert resp.status_code == 200
    assert len(resp.json()["suggestions"]) <= 3


@pytest.mark.asyncio
async def test_suggested_sources_cache_hit_skips_db():
    """A Redis cache hit returns data without querying the DB."""
    import json
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id)

    cached_response = {
        "suggestions": [
            {
                "id": str(uuid.uuid4()),
                "name": "Cached Source",
                "url": "https://cached.com",
                "health_score": 0.95,
                "matched_topics": ["AI"],
                "article_count": 5,
            }
        ],
        "based_on_topics": ["AI"],
    }
    redis_mock = _make_redis_mock()
    redis_mock.get = AsyncMock(return_value=json.dumps(cached_response))

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)), \
         patch("app.services.seen_service.get_redis", AsyncMock(return_value=redis_mock)):
        # Pass NO execute side-effects — the DB must not be hit on a cache hit
        app = _build_app_for_suggested_sources(user, pref, [])
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.get("/api/v1/personalization/suggested-sources")

    assert resp.status_code == 200
    data = resp.json()
    assert data["suggestions"][0]["name"] == "Cached Source"


# ===========================================================================
# Tests: topic insertion — regression against race-condition fix
# (update_preferences must db.commit() before returning so the next request
#  from the same client sees the persisted topics immediately)
# ===========================================================================

def _build_app_with_commit_check(current_user, pref):
    """Like _build_app_with_mocks but tracks whether db.commit() was called."""
    from fastapi import FastAPI
    from app.api import personalization as pers_module
    from app.api.deps import get_current_user
    from app.database import get_db

    commit_calls = []

    app = FastAPI()
    app.include_router(pers_module.router, prefix="/api/v1/personalization")

    async def mock_db():
        db = AsyncMock()
        db.flush = AsyncMock()
        db.commit = AsyncMock(side_effect=lambda: commit_calls.append(True))
        db.execute = AsyncMock()
        result_mock = MagicMock()
        result_mock.scalar_one_or_none = MagicMock(return_value=None)
        db.execute.return_value = result_mock
        yield db

    app.dependency_overrides[get_current_user] = lambda: current_user
    app.dependency_overrides[get_db] = mock_db
    app._commit_calls = commit_calls  # expose for assertion
    return app


@pytest.mark.asyncio
async def test_update_preferences_calls_commit_not_just_flush():
    """update_preferences must call db.commit() to avoid race-condition with
    subsequent GET /preferences from the same client (e.g. after onboarding)."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id, preferred_topics=[])

    app = _build_app_with_commit_check(user, pref)
    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.put(
                "/api/v1/personalization/preferences",
                json={"preferred_topics": ["AI", "Finance", "Climate"]},
            )

    assert resp.status_code == 200
    # Commit must be called so the transaction is visible to subsequent requests
    assert app._commit_calls, "db.commit() was not called — topics may not be persisted before response"
    assert pref.preferred_topics == ["AI", "Finance", "Climate"]


@pytest.mark.asyncio
async def test_update_preferences_topics_visible_in_response():
    """The response body must include the newly set topics immediately."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id, preferred_topics=["AI"])

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        app = _build_app_with_mocks(user, pref)
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.put(
                "/api/v1/personalization/preferences",
                json={"preferred_topics": ["AI", "Robotics", "Space"]},
            )

    assert resp.status_code == 200
    returned_topics = resp.json()["preferred_topics"]
    assert "AI" in returned_topics
    assert "Robotics" in returned_topics
    assert "Space" in returned_topics


@pytest.mark.asyncio
async def test_update_preferences_empty_list_clears_topics():
    """Setting preferred_topics to [] removes all followed topics."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id, preferred_topics=["AI", "Finance"])

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        app = _build_app_with_mocks(user, pref)
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.put(
                "/api/v1/personalization/preferences",
                json={"preferred_topics": []},
            )

    assert resp.status_code == 200
    assert pref.preferred_topics == []
    assert resp.json()["preferred_topics"] == []


@pytest.mark.asyncio
async def test_update_preferences_with_topic_priorities_saved():
    """Topic priorities are saved alongside preferred_topics."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(user_id=user.id, preferred_topics=[], topic_priorities={})

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        app = _build_app_with_mocks(user, pref)
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.put(
                "/api/v1/personalization/preferences",
                json={
                    "preferred_topics": ["AI", "Finance"],
                    "topic_priorities": {"AI": 3, "Finance": 2},
                },
            )

    assert resp.status_code == 200
    assert pref.preferred_topics == ["AI", "Finance"]
    assert pref.topic_priorities == {"AI": 3, "Finance": 2}


@pytest.mark.asyncio
async def test_update_preferences_partial_update_preserves_other_fields():
    """Sending only preferred_topics does not overwrite blocked_topics."""
    from httpx import AsyncClient, ASGITransport

    user = MagicMock()
    user.id = uuid.uuid4()
    pref = _make_user_pref(
        user_id=user.id,
        preferred_topics=["AI"],
        blocked_topics=["Politics"],
    )

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)):
        app = _build_app_with_mocks(user, pref)
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.put(
                "/api/v1/personalization/preferences",
                json={"preferred_topics": ["AI", "Finance"]},
            )

    assert resp.status_code == 200
    # blocked_topics must not be cleared
    assert "Politics" in pref.blocked_topics
    assert "Finance" in pref.preferred_topics


# ===========================================================================
# Tests: analyze_interest_profile endpoint
# ===========================================================================

@pytest.mark.asyncio
async def test_analyze_profile_returns_expected_shape():
    """analyze-profile returns topic_distribution, suggest_add, suggest_remove, insight."""
    from httpx import AsyncClient, ASGITransport
    from unittest.mock import AsyncMock, MagicMock, patch
    import uuid

    user = MagicMock()
    user.id = uuid.uuid4()

    pref = _make_user_pref(
        user_id=user.id,
        preferred_topics=["AI", "Finance"],
    )

    # DB returns empty result sets (no reading history)
    def _make_empty_result():
        r = MagicMock()
        r.all = MagicMock(return_value=[])
        r.one = MagicMock(return_value=(0, 0))
        r.scalar_one_or_none = MagicMock(return_value=None)
        r.scalar = MagicMock(return_value=0)
        return r

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)), \
         patch("app.api.personalization._chat_json", AsyncMock(return_value={"insight": "You love tech!"})):
        app = _build_app_with_mocks(user, pref)
        app.dependency_overrides.update(_build_app_with_mocks(user, pref).dependency_overrides)

        # Override db to return empty results
        from app.api.deps import get_current_user
        from app.database import get_db

        async def mock_db_empty():
            db = AsyncMock()
            db.flush = AsyncMock()
            db.commit = AsyncMock()
            db.execute = AsyncMock(return_value=_make_empty_result())
            yield db

        app.dependency_overrides[get_current_user] = lambda: user
        app.dependency_overrides[get_db] = mock_db_empty

        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post("/api/v1/personalization/analyze-profile")

    assert resp.status_code == 200
    data = resp.json()
    assert "topic_distribution" in data
    assert "suggest_add" in data
    assert "suggest_remove" in data
    assert "insight" in data
    assert "total_articles_analyzed" in data
    # With no reading history, distribution should be empty
    assert isinstance(data["topic_distribution"], list)
    assert isinstance(data["suggest_add"], list)
    assert isinstance(data["suggest_remove"], list)


@pytest.mark.asyncio
async def test_analyze_profile_suggest_remove_low_read_topics():
    """Topics followed but not read should appear in suggest_remove."""
    from httpx import AsyncClient, ASGITransport
    from unittest.mock import AsyncMock, MagicMock, patch
    import uuid

    user = MagicMock()
    user.id = uuid.uuid4()

    # User follows AI and Finance, but only reads AI articles
    pref = _make_user_pref(
        user_id=user.id,
        preferred_topics=["AI", "Politics"],  # Politics barely read
    )

    # Simulate reading history: only AI topics
    def _make_result_with_topics():
        r = MagicMock()
        r.all = MagicMock(return_value=[(["AI", "Technology"], 60)])
        return r

    def _make_empty_result():
        r = MagicMock()
        r.all = MagicMock(return_value=[])
        return r

    call_count = 0

    async def mock_execute(*args, **kwargs):
        nonlocal call_count
        call_count += 1
        if call_count == 1:
            return _make_result_with_topics()  # seen articles with topics
        return _make_empty_result()  # chat messages

    with patch("app.services.personalization_service.get_or_create_preferences", AsyncMock(return_value=pref)), \
         patch("app.api.personalization._chat_json", AsyncMock(return_value={"insight": ""})):
        from app.api.deps import get_current_user
        from app.database import get_db
        from app.api import personalization as pers_module
        from fastapi import FastAPI

        app = FastAPI()
        app.include_router(pers_module.router, prefix="/api/v1/personalization")

        async def mock_db():
            db = AsyncMock()
            db.flush = AsyncMock()
            db.commit = AsyncMock()
            db.execute = AsyncMock(side_effect=mock_execute)
            yield db

        app.dependency_overrides[get_current_user] = lambda: user
        app.dependency_overrides[get_db] = mock_db

        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post("/api/v1/personalization/analyze-profile")

    assert resp.status_code == 200
    data = resp.json()
    # Politics was followed but has 0 reads — should appear in suggest_remove
    assert "Politics" in data["suggest_remove"]

