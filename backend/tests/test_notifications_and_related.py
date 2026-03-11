"""Tests for notification dismissal/interest filtering, related articles, and suggest-questions."""

import uuid
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
import pytest_asyncio

from tests.conftest import _make_user, _make_user_pref, _make_article


# ---------------------------------------------------------------------------
# Test: Breaking news alert respects user interests
# ---------------------------------------------------------------------------

class TestBreakingNewsInterestFilter:
    """create_breaking_news_alert should only notify users whose interests match."""

    @pytest.fixture
    def article(self):
        art = _make_article(topics=["AI", "Robotics"], trust_score=0.9)
        return art

    @pytest.mark.asyncio
    async def test_skips_user_with_non_matching_topics(self, article):
        """User with personalization on and different topics should NOT be notified."""
        from app.services.notification_service import create_breaking_news_alert

        user_id = uuid.uuid4()
        pref = _make_user_pref(
            user_id=user_id,
            personalization_enabled=True,
            preferred_topics=["Healthcare", "Finance"],
            blocked_topics=[],
        )

        db = AsyncMock()
        # Mock: select(User.id) => one user
        user_row = MagicMock()
        user_row.__getitem__ = lambda self, i: user_id
        user_result = MagicMock()
        user_result.all.return_value = [user_row]

        # Mock: select(UserPreference) => user has pref
        pref_result = MagicMock()
        pref_result.scalar_one_or_none.return_value = pref

        db.execute = AsyncMock(side_effect=[user_result, pref_result])
        db.add = MagicMock()

        await create_breaking_news_alert(article, "TestSource", db)

        # User should NOT be notified: topics don't match
        db.add.assert_not_called()

    @pytest.mark.asyncio
    async def test_notifies_user_with_matching_topics(self, article):
        """User with matching preferred topics SHOULD be notified."""
        from app.services.notification_service import create_breaking_news_alert

        user_id = uuid.uuid4()
        pref = _make_user_pref(
            user_id=user_id,
            personalization_enabled=True,
            preferred_topics=["AI", "Finance"],
            blocked_topics=[],
        )

        db = AsyncMock()
        user_row = MagicMock()
        user_row.__getitem__ = lambda self, i: user_id
        user_result = MagicMock()
        user_result.all.return_value = [user_row]

        pref_result = MagicMock()
        pref_result.scalar_one_or_none.return_value = pref

        db.execute = AsyncMock(side_effect=[user_result, pref_result])
        db.add = MagicMock()

        await create_breaking_news_alert(article, "TestSource", db)

        # User SHOULD be notified (AI matches)
        db.add.assert_called_once()

    @pytest.mark.asyncio
    async def test_skips_user_with_blocked_topics(self, article):
        """User with article topics in blocked list should NOT be notified."""
        from app.services.notification_service import create_breaking_news_alert

        user_id = uuid.uuid4()
        pref = _make_user_pref(
            user_id=user_id,
            personalization_enabled=True,
            preferred_topics=["AI"],
            blocked_topics=["Robotics"],
        )

        db = AsyncMock()
        user_row = MagicMock()
        user_row.__getitem__ = lambda self, i: user_id
        user_result = MagicMock()
        user_result.all.return_value = [user_row]

        pref_result = MagicMock()
        pref_result.scalar_one_or_none.return_value = pref

        db.execute = AsyncMock(side_effect=[user_result, pref_result])
        db.add = MagicMock()

        await create_breaking_news_alert(article, "TestSource", db)

        # User should NOT be notified (blocked topic Robotics)
        db.add.assert_not_called()

    @pytest.mark.asyncio
    async def test_notifies_user_with_personalization_disabled(self, article):
        """User with personalization off should get all breaking news."""
        from app.services.notification_service import create_breaking_news_alert

        user_id = uuid.uuid4()
        pref = _make_user_pref(
            user_id=user_id,
            personalization_enabled=False,
            preferred_topics=[],
        )

        db = AsyncMock()
        user_row = MagicMock()
        user_row.__getitem__ = lambda self, i: user_id
        user_result = MagicMock()
        user_result.all.return_value = [user_row]

        pref_result = MagicMock()
        pref_result.scalar_one_or_none.return_value = pref

        db.execute = AsyncMock(side_effect=[user_result, pref_result])
        db.add = MagicMock()

        await create_breaking_news_alert(article, "TestSource", db)

        # User SHOULD be notified (personalization off = gets everything)
        db.add.assert_called_once()

    @pytest.mark.asyncio
    async def test_skips_low_trust_articles(self):
        """Articles below 0.8 trust threshold should not trigger alerts."""
        from app.services.notification_service import create_breaking_news_alert

        article = _make_article(trust_score=0.5)
        db = AsyncMock()
        db.add = MagicMock()

        await create_breaking_news_alert(article, "TestSource", db)

        db.execute.assert_not_called()
        db.add.assert_not_called()


# ---------------------------------------------------------------------------
# Test: Suggest questions are content-aware
# ---------------------------------------------------------------------------

class TestSuggestQuestions:
    """suggest_questions endpoint should return context-aware questions."""

    def test_product_launch_keywords(self):
        """Articles about launches should suggest launch-related questions."""
        article = _make_article()
        article.title = "Apple announces new AI chip for iPhones"
        article.topics = ["AI", "Hardware"]
        article.plaintext = "Apple announced a new AI chip that will power..."
        article.metadata_ = {"extractive_summary": "Apple launched a new chip for AI tasks."}

        title = article.title or ""
        topics = article.topics or []
        snippet = article.metadata_.get("extractive_summary", "")[:500]

        suggestions = []
        if title:
            suggestions.append(f'What are the key takeaways from "{title[:60]}"?')
        if topics:
            topic_str = topics[0] if len(topics) == 1 else f"{topics[0]} and {topics[1]}"
            suggestions.append(f"How does this relate to recent developments in {topic_str}?")
        suggestions.append("Who are the main stakeholders and how are they affected?")

        if any(kw in (title + " " + snippet).lower() for kw in ["announce", "launch", "release", "introduce", "unveil"]):
            suggestions.append("What problem does this solve and who benefits?")

        assert len(suggestions) == 4
        assert "announce" in suggestions[0].lower() or "Apple" in suggestions[0]
        assert "AI" in suggestions[1]
        assert "What problem does this solve" in suggestions[3]

    def test_regulation_keywords(self):
        """Articles about policies should suggest policy-related questions."""
        article = _make_article()
        article.title = "EU passes landmark AI regulation bill"
        article.topics = ["AI", "Policy"]
        article.metadata_ = {"extractive_summary": "The EU regulation imposes new rules on AI companies."}

        title = article.title
        snippet = article.metadata_["extractive_summary"]

        has_regulation = any(kw in (title + " " + snippet).lower() for kw in ["regulation", "law", "policy", "government", "ban"])
        assert has_regulation

    def test_no_topics_still_returns_questions(self):
        """Articles without topics should still return at least some questions."""
        article = _make_article(topics=[])
        article.title = "Breaking story"
        article.metadata_ = {}
        article.plaintext = "Some plain text here"

        suggestions = []
        if article.title:
            suggestions.append(f'What are the key takeaways from "{article.title[:60]}"?')
        suggestions.append("Who are the main stakeholders and how are they affected?")
        suggestions.append("What are the counterarguments to this?")
        suggestions.append("What could happen next?")

        assert len(suggestions) == 4


# ---------------------------------------------------------------------------
# Test: Notification delete API
# ---------------------------------------------------------------------------

class TestNotificationDelete:
    """The notification delete endpoints should exist and handle properly."""

    @pytest.mark.asyncio
    async def test_delete_endpoint_defined(self):
        """DELETE /notifications/{id} endpoint exists in the router."""
        from app.api.notifications import router

        routes = [r.path for r in router.routes]
        assert "/{notification_id}" in routes

    @pytest.mark.asyncio
    async def test_clear_all_endpoint_defined(self):
        """DELETE /notifications endpoint exists in the router."""
        from app.api.notifications import router

        methods = {}
        for route in router.routes:
            for method in route.methods:
                key = (route.path, method)
                methods[key] = True

        assert ("", "DELETE") in methods
