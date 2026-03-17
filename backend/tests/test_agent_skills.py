"""Comprehensive tests for AI Agent skills.

Covers:
  - Skill routing (_route_skill) — classification of user intent
  - All 7 skill implementations: summarize, research, discover, trends,
    newsforge, briefing, general
  - Main chat() handler — session creation, message persistence, routing
  - chat_stream() handler — SSE format, skill info, references, done event
  - Session management — list, get messages, delete
  - compute_trends() — background trend computation
  - Language support — Vietnamese and English
  - Edge cases — no articles, no OpenAI client, empty history

All tests use mocked DB and OpenAI client; no live services required.
"""

import json
import uuid
import pytest
import pytest_asyncio
from unittest.mock import AsyncMock, MagicMock, patch
from datetime import datetime, timezone, timedelta
from collections import Counter

from tests.conftest import _make_user, _make_article


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


class _FakeArticle:
    """Stand-in for Article that avoids SQLAlchemy instrumentation."""

    def __init__(
        self,
        title="Test Article",
        url="https://example.com/article",
        topics=None,
        plaintext=None,
        source_id=None,
        published_at=None,
        ingested_at=None,
        trust_score=0.85,
        metadata_=None,
        embedding=None,
    ):
        self.id = uuid.uuid4()
        self.title = title
        self.url = url
        self.topics = topics or ["AI", "Technology"]
        self.plaintext = plaintext or f"Content about {title}."
        self.source_id = source_id or uuid.uuid4()
        self.published_at = published_at or datetime.now(timezone.utc)
        self.ingested_at = ingested_at or datetime.now(timezone.utc)
        self.trust_score = trust_score
        self.metadata_ = metadata_ or {}
        self.embedding = embedding
        self.is_deleted = False
        self.status = "ready"


class _FakeChatSession:
    """Stand-in for ChatSession."""

    def __init__(self, user_id=None, title="New conversation"):
        self.id = uuid.uuid4()
        self.user_id = user_id or uuid.uuid4()
        self.title = title
        self.message_count = 0
        self.metadata_ = {}
        self.created_at = datetime.now(timezone.utc)
        self.updated_at = datetime.now(timezone.utc)
        self.is_archived = "false"


class _FakeChatMessage:
    """Stand-in for ChatMessage."""

    def __init__(self, role="user", content="Hello", skill_used=None, references=None):
        self.id = uuid.uuid4()
        self.role = MagicMock(value=role)
        self.content = content
        self.skill_used = skill_used
        self.references = references or []
        self.created_at = datetime.now(timezone.utc)


def _mock_openai_response(content: str):
    """Create a mock OpenAI chat completion response."""
    choice = MagicMock()
    choice.message.content = content
    resp = MagicMock()
    resp.choices = [choice]
    return resp


def _mock_openai_json_response(data: dict):
    """Create a mock OpenAI JSON response for the router."""
    return _mock_openai_response(json.dumps(data))


def _mock_db_with_articles(articles: list[_FakeArticle], source_names: dict = None):
    """Create a mock AsyncSession that returns given articles."""
    db = AsyncMock()
    source_names = source_names or {}

    async def _execute(stmt, *a, **kw):
        result = MagicMock()
        # Check if the query is for sources (returns id, name tuples)
        stmt_str = str(stmt) if hasattr(stmt, "__str__") else ""
        result.scalars = MagicMock(
            return_value=MagicMock(all=MagicMock(return_value=articles))
        )
        result.all = MagicMock(
            return_value=[
                MagicMock(id=sid, name=sname) for sid, sname in source_names.items()
            ]
        )
        result.scalar_one_or_none = MagicMock(return_value=None)
        return result

    db.execute = AsyncMock(side_effect=_execute)
    db.add = MagicMock()
    db.flush = AsyncMock()
    db.delete = AsyncMock()
    return db


# ═══════════════════════════════════════════════════════════════════════
#  1. Skill Routing Tests
# ═══════════════════════════════════════════════════════════════════════


class TestSkillRouting:
    """Verify _route_skill classifies user intent correctly."""

    @pytest.mark.asyncio
    async def test_route_summarize_en(self):
        """English summarize intent."""
        from app.services.agent_service import _route_skill

        with patch("app.services.agent_service.client") as mock_client:
            mock_client.chat.completions.create = AsyncMock(
                return_value=_mock_openai_json_response(
                    {"skill": "summarize", "topic": "AI"}
                )
            )
            skill, topic = await _route_skill("What happened with AI this week?")
            assert skill == "summarize"
            assert topic == "AI"

    @pytest.mark.asyncio
    async def test_route_summarize_vi(self):
        """Vietnamese summarize intent."""
        from app.services.agent_service import _route_skill

        with patch("app.services.agent_service.client") as mock_client:
            mock_client.chat.completions.create = AsyncMock(
                return_value=_mock_openai_json_response(
                    {"skill": "summarize", "topic": "công nghệ"}
                )
            )
            skill, topic = await _route_skill(
                "Điều gì đã xảy ra với công nghệ tuần này?"
            )
            assert skill == "summarize"
            assert topic == "công nghệ"

    @pytest.mark.asyncio
    async def test_route_research(self):
        from app.services.agent_service import _route_skill

        with patch("app.services.agent_service.client") as mock_client:
            mock_client.chat.completions.create = AsyncMock(
                return_value=_mock_openai_json_response(
                    {"skill": "research", "topic": "Nvidia"}
                )
            )
            skill, topic = await _route_skill("Why is Nvidia stock rising?")
            assert skill == "research"
            assert topic == "Nvidia"

    @pytest.mark.asyncio
    async def test_route_discover(self):
        from app.services.agent_service import _route_skill

        with patch("app.services.agent_service.client") as mock_client:
            mock_client.chat.completions.create = AsyncMock(
                return_value=_mock_openai_json_response(
                    {"skill": "discover", "topic": None}
                )
            )
            skill, topic = await _route_skill("Suggest new topics for me")
            assert skill == "discover"

    @pytest.mark.asyncio
    async def test_route_trends(self):
        from app.services.agent_service import _route_skill

        with patch("app.services.agent_service.client") as mock_client:
            mock_client.chat.completions.create = AsyncMock(
                return_value=_mock_openai_json_response(
                    {"skill": "trends", "topic": None}
                )
            )
            skill, topic = await _route_skill("What's trending right now?")
            assert skill == "trends"

    @pytest.mark.asyncio
    async def test_route_newsforge(self):
        from app.services.agent_service import _route_skill

        with patch("app.services.agent_service.client") as mock_client:
            mock_client.chat.completions.create = AsyncMock(
                return_value=_mock_openai_json_response(
                    {"skill": "newsforge", "topic": "AI regulation"}
                )
            )
            skill, topic = await _route_skill("Write an article about AI regulation")
            assert skill == "newsforge"

    @pytest.mark.asyncio
    async def test_route_briefing(self):
        from app.services.agent_service import _route_skill

        with patch("app.services.agent_service.client") as mock_client:
            mock_client.chat.completions.create = AsyncMock(
                return_value=_mock_openai_json_response(
                    {"skill": "briefing", "topic": None}
                )
            )
            skill, topic = await _route_skill(
                "Give me a briefing of today's top stories"
            )
            assert skill == "briefing"

    @pytest.mark.asyncio
    async def test_route_briefing_vi(self):
        from app.services.agent_service import _route_skill

        with patch("app.services.agent_service.client") as mock_client:
            mock_client.chat.completions.create = AsyncMock(
                return_value=_mock_openai_json_response(
                    {"skill": "briefing", "topic": None}
                )
            )
            skill, topic = await _route_skill("Điểm tin buổi sáng")
            assert skill == "briefing"

    @pytest.mark.asyncio
    async def test_route_general(self):
        from app.services.agent_service import _route_skill

        with patch("app.services.agent_service.client") as mock_client:
            mock_client.chat.completions.create = AsyncMock(
                return_value=_mock_openai_json_response(
                    {"skill": "general", "topic": None}
                )
            )
            skill, topic = await _route_skill("Hello, who are you?")
            assert skill == "general"

    @pytest.mark.asyncio
    async def test_route_fallback_no_client(self):
        """When OpenAI client is None, fallback to general skill."""
        from app.services.agent_service import _route_skill

        with patch("app.services.agent_service.client", None):
            skill, topic = await _route_skill("What's happening?")
            assert skill == "general"
            assert topic is None

    @pytest.mark.asyncio
    async def test_route_invalid_skill_falls_back_to_general(self):
        """Unknown skill from LLM falls back to general."""
        from app.services.agent_service import _route_skill

        with patch("app.services.agent_service.client") as mock_client:
            mock_client.chat.completions.create = AsyncMock(
                return_value=_mock_openai_json_response(
                    {"skill": "unknown_skill", "topic": None}
                )
            )
            skill, topic = await _route_skill("Do something unusual")
            assert skill == "general"

    @pytest.mark.asyncio
    async def test_route_api_error_falls_back_to_general(self):
        """OpenAI API error falls back to general skill."""
        from app.services.agent_service import _route_skill

        with patch("app.services.agent_service.client") as mock_client:
            mock_client.chat.completions.create = AsyncMock(
                side_effect=Exception("API error")
            )
            skill, topic = await _route_skill("Some question")
            assert skill == "general"
            assert topic is None


# ═══════════════════════════════════════════════════════════════════════
#  2. Skill Implementation Tests
# ═══════════════════════════════════════════════════════════════════════


class TestSkillSummarize:
    """Test the summarize skill."""

    @pytest.mark.asyncio
    async def test_summarize_with_topic_and_articles(self):
        from app.services.agent_service import _skill_summarize

        articles = [
            _FakeArticle(title="AI breakthrough announced", topics=["AI"]),
            _FakeArticle(title="New AI regulations in EU", topics=["AI", "Policy"]),
        ]
        db = _mock_db_with_articles(articles)

        with patch(
            "app.services.agent_service._find_relevant_articles_for_topic",
            new_callable=AsyncMock,
        ) as mock_find:
            mock_find.return_value = articles
            with patch("app.services.agent_service.client") as mock_client:
                mock_client.chat.completions.create = AsyncMock(
                    return_value=_mock_openai_response(
                        "**AI Developments:**\n- AI breakthrough\n- EU regulations"
                    )
                )
                text, refs = await _skill_summarize("AI", db, "en")
                assert "AI" in text
                assert len(refs) == 2

    @pytest.mark.asyncio
    async def test_summarize_no_articles(self):
        from app.services.agent_service import _skill_summarize

        db = _mock_db_with_articles([])

        with patch(
            "app.services.agent_service._find_relevant_articles_for_topic",
            new_callable=AsyncMock,
        ) as mock_find:
            mock_find.return_value = []
            text, refs = await _skill_summarize("quantum computing", db, "en")
            assert "No recent articles" in text or "quantum computing" in text
            assert refs == []

    @pytest.mark.asyncio
    async def test_summarize_no_topic_uses_recent(self):
        """When no topic specified, uses most recent articles."""
        from app.services.agent_service import _skill_summarize

        articles = [_FakeArticle(title=f"Article {i}") for i in range(5)]
        db = _mock_db_with_articles(articles)

        with patch("app.services.agent_service.client") as mock_client:
            mock_client.chat.completions.create = AsyncMock(
                return_value=_mock_openai_response("Here's a summary of recent news.")
            )
            text, refs = await _skill_summarize(None, db, "en")
            assert len(refs) == 5

    @pytest.mark.asyncio
    async def test_summarize_no_client(self):
        """When OpenAI client is None, returns unavailable message."""
        from app.services.agent_service import _skill_summarize

        articles = [_FakeArticle()]
        db = _mock_db_with_articles(articles)

        with patch(
            "app.services.agent_service._find_relevant_articles_for_topic",
            new_callable=AsyncMock,
        ) as mock_find:
            mock_find.return_value = articles
            with patch("app.services.agent_service.client", None):
                text, refs = await _skill_summarize("AI", db, "en")
                assert "unavailable" in text.lower()

    @pytest.mark.asyncio
    async def test_summarize_vietnamese(self):
        """Summarize with Vietnamese language setting."""
        from app.services.agent_service import _skill_summarize

        articles = [_FakeArticle(title="Tin tức AI mới")]
        db = _mock_db_with_articles(articles)

        with patch(
            "app.services.agent_service._find_relevant_articles_for_topic",
            new_callable=AsyncMock,
        ) as mock_find:
            mock_find.return_value = articles
            with patch("app.services.agent_service.client") as mock_client:
                mock_client.chat.completions.create = AsyncMock(
                    return_value=_mock_openai_response("Tóm tắt tin AI...")
                )
                text, refs = await _skill_summarize("AI", db, "vi")
                # Verify the LLM was asked to respond in Vietnamese
                call_args = mock_client.chat.completions.create.call_args
                system_msg = call_args.kwargs["messages"][0]["content"]
                assert "Vietnamese" in system_msg


class TestSkillResearch:
    """Test the research skill."""

    @pytest.mark.asyncio
    async def test_research_with_articles(self):
        from app.services.agent_service import _skill_research

        articles = [
            _FakeArticle(title="Nvidia Q1 earnings beat", topics=["Nvidia", "Finance"]),
        ]
        db = _mock_db_with_articles(articles)

        with patch(
            "app.services.agent_service._find_relevant_articles_for_topic",
            new_callable=AsyncMock,
        ) as mock_find:
            mock_find.return_value = articles
            with patch("app.services.agent_service.client") as mock_client:
                mock_client.chat.completions.create = AsyncMock(
                    return_value=_mock_openai_response(
                        "Nvidia stock is rising because..."
                    )
                )
                text, refs = await _skill_research(
                    "Why is Nvidia stock rising?", "Nvidia", db, "en"
                )
                assert "Nvidia" in text
                assert len(refs) == 1

    @pytest.mark.asyncio
    async def test_research_no_articles(self):
        from app.services.agent_service import _skill_research

        db = _mock_db_with_articles([])

        with patch(
            "app.services.agent_service._find_relevant_articles_for_topic",
            new_callable=AsyncMock,
        ) as mock_find:
            mock_find.return_value = []
            text, refs = await _skill_research(
                "What is dark matter?", "dark matter", db, "en"
            )
            assert "couldn't find" in text.lower() or "knowledge base" in text.lower()
            assert refs == []

    @pytest.mark.asyncio
    async def test_research_uses_30_day_window(self):
        """Research should search 30 days, not just 7 like summarize."""
        from app.services.agent_service import _skill_research

        db = _mock_db_with_articles([])

        with patch(
            "app.services.agent_service._find_relevant_articles_for_topic",
            new_callable=AsyncMock,
        ) as mock_find:
            mock_find.return_value = []
            await _skill_research("Test question", "test", db, "en")
            # Verify days=30 was passed
            call_args = mock_find.call_args
            assert call_args.kwargs.get("days") == 30


class TestSkillDiscover:
    """Test the discover skill."""

    @pytest.mark.asyncio
    async def test_discover_with_reading_history(self):
        from app.services.agent_service import _skill_discover

        user_id = uuid.uuid4()
        db = AsyncMock()

        # Mock reading history with topics
        topics_result = MagicMock()
        topics_result.scalars = MagicMock(
            return_value=MagicMock(
                all=MagicMock(
                    return_value=[
                        ["AI", "Technology"],
                        ["AI", "Startups"],
                        ["Finance", "Technology"],
                    ]
                )
            )
        )
        db.execute = AsyncMock(return_value=topics_result)

        with patch("app.services.agent_service.client") as mock_client:
            mock_client.chat.completions.create = AsyncMock(
                return_value=_mock_openai_response(
                    "Based on your interests in AI and Technology, try: Robotics, Quantum Computing..."
                )
            )
            text, refs = await _skill_discover(user_id, db, "en")
            assert "AI" in text or "Technology" in text or "Robotics" in text

    @pytest.mark.asyncio
    async def test_discover_no_history(self):
        from app.services.agent_service import _skill_discover

        user_id = uuid.uuid4()
        db = AsyncMock()
        topics_result = MagicMock()
        topics_result.scalars = MagicMock(
            return_value=MagicMock(all=MagicMock(return_value=[]))
        )
        db.execute = AsyncMock(return_value=topics_result)

        text, refs = await _skill_discover(user_id, db, "en")
        assert (
            "enough reading history" in text.lower() or "few articles" in text.lower()
        )
        assert refs == []

    @pytest.mark.asyncio
    async def test_discover_no_client(self):
        """Without OpenAI, returns raw topic list."""
        from app.services.agent_service import _skill_discover

        user_id = uuid.uuid4()
        db = AsyncMock()
        topics_result = MagicMock()
        topics_result.scalars = MagicMock(
            return_value=MagicMock(all=MagicMock(return_value=[["AI"], ["Crypto"]]))
        )
        db.execute = AsyncMock(return_value=topics_result)

        with patch("app.services.agent_service.client", None):
            text, refs = await _skill_discover(user_id, db, "en")
            assert "AI" in text


class TestSkillTrends:
    """Test the trends skill."""

    @pytest.mark.asyncio
    async def test_trends_with_data(self):
        from app.services.agent_service import _skill_trends

        db = AsyncMock()
        # Mock article rows: (topics, title, id, url)
        rows = [
            (
                ["AI", "Technology"],
                "AI breakthrough",
                uuid.uuid4(),
                "https://example.com/1",
            ),
            (["AI"], "AI regulation update", uuid.uuid4(), "https://example.com/2"),
            (["Finance"], "Market update", uuid.uuid4(), "https://example.com/3"),
            (["AI", "Finance"], "AI in banking", uuid.uuid4(), "https://example.com/4"),
        ]
        result = MagicMock()
        result.all = MagicMock(return_value=rows)
        db.execute = AsyncMock(return_value=result)

        with patch("app.services.agent_service.client") as mock_client:
            mock_client.chat.completions.create = AsyncMock(
                return_value=_mock_openai_response(
                    "**Trending Topics:**\n- **AI** — 3 articles\n- **Finance** — 2 articles"
                )
            )
            text, refs = await _skill_trends(db, "en")
            assert "AI" in text or "Trending" in text
            assert len(refs) > 0

    @pytest.mark.asyncio
    async def test_trends_no_data(self):
        from app.services.agent_service import _skill_trends

        db = AsyncMock()
        result = MagicMock()
        result.all = MagicMock(return_value=[])
        db.execute = AsyncMock(return_value=result)

        text, refs = await _skill_trends(db, "en")
        assert "No trending" in text or "no trending" in text.lower()
        assert refs == []

    @pytest.mark.asyncio
    async def test_trends_no_client(self):
        """Without OpenAI, returns formatted trend text directly."""
        from app.services.agent_service import _skill_trends

        db = AsyncMock()
        rows = [
            (["AI"], "AI news", uuid.uuid4(), "https://example.com/ai"),
            (["AI"], "More AI news", uuid.uuid4(), "https://example.com/ai2"),
        ]
        result = MagicMock()
        result.all = MagicMock(return_value=rows)
        db.execute = AsyncMock(return_value=result)

        with patch("app.services.agent_service.client", None):
            text, refs = await _skill_trends(db, "en")
            assert "Trending" in text
            assert "AI" in text


class TestSkillNewsforge:
    """Test the newsforge skill."""

    @pytest.mark.asyncio
    async def test_newsforge_with_articles(self):
        from app.services.agent_service import _skill_newsforge

        articles = [
            _FakeArticle(title="EU AI Act passes", topics=["AI", "Policy"]),
        ]
        db = _mock_db_with_articles(articles)

        with patch(
            "app.services.agent_service._find_relevant_articles_for_topic",
            new_callable=AsyncMock,
        ) as mock_find:
            mock_find.return_value = articles
            with patch("app.services.agent_service.client") as mock_client:
                mock_client.chat.completions.create = AsyncMock(
                    return_value=_mock_openai_response(
                        "# EU AI Act: What You Need to Know\n\nThe European Union has passed..."
                    )
                )
                text, refs = await _skill_newsforge(
                    "Write about EU AI Act", "EU AI Act", db, "en"
                )
                assert "#" in text or "EU" in text
                assert len(refs) == 1

    @pytest.mark.asyncio
    async def test_newsforge_no_client(self):
        from app.services.agent_service import _skill_newsforge

        articles = [_FakeArticle()]
        db = _mock_db_with_articles(articles)

        with patch(
            "app.services.agent_service._find_relevant_articles_for_topic",
            new_callable=AsyncMock,
        ) as mock_find:
            mock_find.return_value = articles
            with patch("app.services.agent_service.client", None):
                text, refs = await _skill_newsforge(
                    "Write something", "topic", db, "en"
                )
                assert "unavailable" in text.lower()


class TestSkillBriefing:
    """Test the briefing skill."""

    @pytest.mark.asyncio
    async def test_briefing_with_articles(self):
        from app.services.agent_service import _skill_briefing

        user_id = uuid.uuid4()
        articles = [
            _FakeArticle(title="Morning news 1", trust_score=0.9, topics=["AI"]),
            _FakeArticle(title="Morning news 2", trust_score=0.85, topics=["Finance"]),
        ]
        db = AsyncMock()

        call_count = {"n": 0}

        async def _execute(stmt, *a, **kw):
            call_count["n"] += 1
            result = MagicMock()
            # First call: source subscriptions (from _get_source_filter_for_user)
            if call_count["n"] == 1:
                result.all = MagicMock(return_value=[])
                result.scalars = MagicMock(
                    return_value=MagicMock(all=MagicMock(return_value=[]))
                )
            # Second call: user reading history
            elif call_count["n"] == 2:
                result.scalars = MagicMock(
                    return_value=MagicMock(all=MagicMock(return_value=[["AI"]]))
                )
            # Third call: articles
            elif call_count["n"] == 3:
                result.scalars = MagicMock(
                    return_value=MagicMock(all=MagicMock(return_value=articles))
                )
            # Fourth+ call: source map
            else:
                result.all = MagicMock(return_value=[])
                result.scalars = MagicMock(
                    return_value=MagicMock(all=MagicMock(return_value=[]))
                )
            return result

        db.execute = AsyncMock(side_effect=_execute)

        with patch("app.services.agent_service.client") as mock_client:
            mock_client.chat.completions.create = AsyncMock(
                return_value=_mock_openai_response(
                    "**Today's Overview**\nBusy day in AI and Finance..."
                )
            )
            text, refs = await _skill_briefing(user_id, db, "en")
            assert "Overview" in text or "Today" in text

    @pytest.mark.asyncio
    async def test_briefing_no_articles(self):
        from app.services.agent_service import _skill_briefing

        user_id = uuid.uuid4()
        db = AsyncMock()

        call_count = {"n": 0}

        async def _execute(stmt, *a, **kw):
            call_count["n"] += 1
            result = MagicMock()
            result.scalars = MagicMock(
                return_value=MagicMock(all=MagicMock(return_value=[]))
            )
            return result

        db.execute = AsyncMock(side_effect=_execute)

        text, refs = await _skill_briefing(user_id, db, "en")
        assert "No new articles" in text or "Check back" in text


class TestSkillGeneral:
    """Test the general conversation skill."""

    @pytest.mark.asyncio
    async def test_general_greeting(self):
        from app.services.agent_service import _skill_general

        with patch("app.services.agent_service.client") as mock_client:
            mock_client.chat.completions.create = AsyncMock(
                return_value=_mock_openai_response(
                    "Hello! I'm DukiNews AI Assistant. How can I help you today?"
                )
            )
            text, refs = await _skill_general("Hello!", [], "en")
            assert "Hello" in text or "DukiNews" in text
            assert refs == []

    @pytest.mark.asyncio
    async def test_general_with_history(self):
        """General skill includes conversation history."""
        from app.services.agent_service import _skill_general

        history = [
            {"role": "user", "content": "What can you do?"},
            {"role": "assistant", "content": "I can summarize, research, and more."},
        ]

        with patch("app.services.agent_service.client") as mock_client:
            mock_client.chat.completions.create = AsyncMock(
                return_value=_mock_openai_response("Sure, I can help with that!")
            )
            text, refs = await _skill_general("Tell me more", history, "en")
            # Verify history was included in the LLM call
            call_args = mock_client.chat.completions.create.call_args
            messages = call_args.kwargs["messages"]
            # System + 2 history + 1 current = 4 messages
            assert len(messages) == 4

    @pytest.mark.asyncio
    async def test_general_no_client(self):
        from app.services.agent_service import _skill_general

        with patch("app.services.agent_service.client", None):
            text, refs = await _skill_general("Hello", [], "en")
            assert "unavailable" in text.lower()

    @pytest.mark.asyncio
    async def test_general_vietnamese(self):
        from app.services.agent_service import _skill_general

        with patch("app.services.agent_service.client") as mock_client:
            mock_client.chat.completions.create = AsyncMock(
                return_value=_mock_openai_response(
                    "Xin chào! Tôi là trợ lý AI DukiNews."
                )
            )
            text, refs = await _skill_general("Xin chào", [], "vi")
            call_args = mock_client.chat.completions.create.call_args
            system_msg = call_args.kwargs["messages"][0]["content"]
            assert "Vietnamese" in system_msg


# ═══════════════════════════════════════════════════════════════════════
#  3. Main Chat Handler Tests
# ═══════════════════════════════════════════════════════════════════════


class TestChatHandler:
    """Test the main chat() function with OpenAI tool-calling."""

    @pytest.mark.asyncio
    async def test_chat_creates_new_session(self):
        from app.services.agent_service import chat

        user_id = uuid.uuid4()
        db = AsyncMock()

        call_count = {"n": 0}

        async def _execute(stmt, *a, **kw):
            call_count["n"] += 1
            result = MagicMock()
            result.scalars = MagicMock(
                return_value=MagicMock(all=MagicMock(return_value=[]))
            )
            result.scalar_one_or_none = MagicMock(return_value=None)
            return result

        db.execute = AsyncMock(side_effect=_execute)
        db.add = MagicMock()
        db.flush = AsyncMock()

        with patch("app.services.agent_service.client") as mock_client:
            # Mock a simple response (no tool calls)
            mock_choice = MagicMock()
            mock_choice.finish_reason = "stop"
            mock_choice.message.content = "Hello! How can I help?"
            mock_choice.message.tool_calls = None
            mock_response = MagicMock()
            mock_response.choices = [mock_choice]
            mock_client.chat.completions.create = AsyncMock(return_value=mock_response)

            result = await chat(
                session_id=None,
                user_id=user_id,
                message="Hello",
                db=db,
                language="en",
            )
            assert "session_id" in result
            assert result["content"] == "Hello! How can I help?"
            assert result["skill_used"] == "general"
            assert "session_title" in result

    @pytest.mark.asyncio
    async def test_chat_with_tool_call(self):
        """Tool call from OpenAI should execute and return results."""
        from app.services.agent_service import chat

        user_id = uuid.uuid4()
        db = AsyncMock()

        async def _execute(stmt, *a, **kw):
            result = MagicMock()
            result.scalars = MagicMock(
                return_value=MagicMock(all=MagicMock(return_value=[]))
            )
            result.scalar_one_or_none = MagicMock(return_value=None)
            return result

        db.execute = AsyncMock(side_effect=_execute)
        db.add = MagicMock()
        db.flush = AsyncMock()

        with patch("app.services.agent_service.client") as mock_client:
            # First call: tool_calls response
            tool_call = MagicMock()
            tool_call.id = "call_123"
            tool_call.function.name = "search_articles"
            tool_call.function.arguments = json.dumps({"query": "AI"})
            first_choice = MagicMock()
            first_choice.finish_reason = "tool_calls"
            first_choice.message.tool_calls = [tool_call]
            first_choice.message.content = None
            first_choice.message.model_dump = MagicMock(
                return_value={
                    "role": "assistant",
                    "content": None,
                    "tool_calls": [
                        {
                            "id": "call_123",
                            "type": "function",
                            "function": {
                                "name": "search_articles",
                                "arguments": '{"query":"AI"}',
                            },
                        }
                    ],
                }
            )
            first_response = MagicMock()
            first_response.choices = [first_choice]

            # Second call: final text response
            final_choice = MagicMock()
            final_choice.message.content = "Here is a summary of AI news."
            final_response = MagicMock()
            final_response.choices = [final_choice]

            mock_client.chat.completions.create = AsyncMock(
                side_effect=[first_response, final_response]
            )

            with patch(
                "app.services.agent_service._execute_tool_call", new_callable=AsyncMock
            ) as mock_exec:
                mock_exec.return_value = (
                    "Found 3 articles about AI",
                    [{"id": "1", "title": "AI Article"}],
                    "search",
                )
                result = await chat(
                    session_id=None,
                    user_id=user_id,
                    message="Summarize AI news",
                    db=db,
                    language="en",
                )
                assert result["content"] == "Here is a summary of AI news."
                assert len(result["references"]) == 1

    @pytest.mark.asyncio
    async def test_chat_existing_session(self):
        """Resuming an existing session should not create a new one."""
        from app.services.agent_service import chat

        user_id = uuid.uuid4()
        session = _FakeChatSession(user_id=user_id, title="Previous chat")
        session.message_count = 4

        db = AsyncMock()

        call_count = {"n": 0}

        async def _execute(stmt, *a, **kw):
            call_count["n"] += 1
            result = MagicMock()
            # First call: session lookup
            if call_count["n"] == 1:
                result.scalar_one_or_none = MagicMock(return_value=session)
            else:
                result.scalars = MagicMock(
                    return_value=MagicMock(all=MagicMock(return_value=[]))
                )
                result.scalar_one_or_none = MagicMock(return_value=None)
            return result

        db.execute = AsyncMock(side_effect=_execute)
        db.add = MagicMock()
        db.flush = AsyncMock()

        with patch("app.services.agent_service.client") as mock_client:
            mock_choice = MagicMock()
            mock_choice.finish_reason = "stop"
            mock_choice.message.content = "Sure!"
            mock_choice.message.tool_calls = None
            mock_response = MagicMock()
            mock_response.choices = [mock_choice]
            mock_client.chat.completions.create = AsyncMock(return_value=mock_response)

            result = await chat(
                session_id=session.id,
                user_id=user_id,
                message="Continue our chat",
                db=db,
                language="en",
            )
            assert result["session_id"] == str(session.id)
            assert result["session_title"] == "Previous chat"

    @pytest.mark.asyncio
    async def test_chat_session_not_found_raises(self):
        """Invalid session_id raises ValueError."""
        from app.services.agent_service import chat

        user_id = uuid.uuid4()
        db = AsyncMock()
        result = MagicMock()
        result.scalar_one_or_none = MagicMock(return_value=None)
        db.execute = AsyncMock(return_value=result)

        with pytest.raises(ValueError, match="not found"):
            await chat(
                session_id=uuid.uuid4(),
                user_id=user_id,
                message="Hello",
                db=db,
            )

    @pytest.mark.asyncio
    async def test_chat_all_tools_callable(self):
        """Verify all defined AGENT_TOOLS can be invoked via chat."""
        from app.services.agent_service import chat, AGENT_TOOLS

        user_id = uuid.uuid4()

        for tool in AGENT_TOOLS:
            tool_name = tool["function"]["name"]
            db = AsyncMock()

            async def _execute(stmt, *a, **kw):
                result = MagicMock()
                result.scalars = MagicMock(
                    return_value=MagicMock(all=MagicMock(return_value=[]))
                )
                result.scalar_one_or_none = MagicMock(return_value=None)
                return result

            db.execute = AsyncMock(side_effect=_execute)
            db.add = MagicMock()
            db.flush = AsyncMock()

            with patch("app.services.agent_service.client") as mock_client:
                tc = MagicMock()
                tc.id = f"call_{tool_name}"
                tc.function.name = tool_name
                tc.function.arguments = "{}"
                first_choice = MagicMock()
                first_choice.finish_reason = "tool_calls"
                first_choice.message.tool_calls = [tc]
                first_choice.message.content = None
                first_choice.message.model_dump = MagicMock(
                    return_value={
                        "role": "assistant",
                        "content": None,
                        "tool_calls": [
                            {
                                "id": f"call_{tool_name}",
                                "type": "function",
                                "function": {"name": tool_name, "arguments": "{}"},
                            }
                        ],
                    }
                )
                first_response = MagicMock()
                first_response.choices = [first_choice]

                final_choice = MagicMock()
                final_choice.message.content = f"Response for {tool_name}"
                final_response = MagicMock()
                final_response.choices = [final_choice]

                mock_client.chat.completions.create = AsyncMock(
                    side_effect=[first_response, final_response]
                )

                with patch(
                    "app.services.agent_service._execute_tool_call",
                    new_callable=AsyncMock,
                ) as mock_exec:
                    mock_exec.return_value = (f"Data from {tool_name}", [], "search")
                    result = await chat(
                        session_id=None,
                        user_id=user_id,
                        message=f"Test {tool_name}",
                        db=db,
                        language="en",
                    )
                    assert result["content"] == f"Response for {tool_name}", (
                        f"Tool {tool_name} failed"
                    )


# ═══════════════════════════════════════════════════════════════════════
#  4. Chat Stream Tests
# ═══════════════════════════════════════════════════════════════════════


class TestChatStream:
    """Test the chat_stream() SSE generator with OpenAI tool-calling."""

    @pytest.mark.asyncio
    async def test_stream_sends_skill_info(self):
        """First SSE event should contain skill classification."""
        from app.services.agent_service import chat_stream

        user_id = uuid.uuid4()
        db = AsyncMock()

        async def _execute(stmt, *a, **kw):
            result = MagicMock()
            result.scalars = MagicMock(
                return_value=MagicMock(all=MagicMock(return_value=[]))
            )
            result.scalar_one_or_none = MagicMock(return_value=None)
            return result

        db.execute = AsyncMock(side_effect=_execute)
        db.add = MagicMock()
        db.flush = AsyncMock()

        with patch("app.services.agent_service.client") as mock_client:
            # Mock a direct response (no tool calls)
            mock_choice = MagicMock()
            mock_choice.finish_reason = "stop"
            mock_choice.message.content = "Hello!"
            mock_choice.message.tool_calls = None
            mock_response = MagicMock()
            mock_response.choices = [mock_choice]
            mock_client.chat.completions.create = AsyncMock(return_value=mock_response)

            chunks = []
            async for chunk in chat_stream(None, user_id, "Hello", db, "en"):
                chunks.append(chunk)

            # First chunk should be skill info
            assert len(chunks) >= 1
            first_data = json.loads(chunks[0].replace("data: ", "").strip())
            assert first_data["type"] == "skill"
            assert first_data["skill"] == "general"

    @pytest.mark.asyncio
    async def test_stream_ends_with_done(self):
        """Last SSE event should be a done event."""
        from app.services.agent_service import chat_stream

        user_id = uuid.uuid4()
        db = AsyncMock()

        async def _execute(stmt, *a, **kw):
            result = MagicMock()
            result.scalars = MagicMock(
                return_value=MagicMock(all=MagicMock(return_value=[]))
            )
            result.scalar_one_or_none = MagicMock(return_value=None)
            return result

        db.execute = AsyncMock(side_effect=_execute)
        db.add = MagicMock()
        db.flush = AsyncMock()

        with patch("app.services.agent_service.client") as mock_client:
            mock_choice = MagicMock()
            mock_choice.finish_reason = "stop"
            mock_choice.message.content = "Response text"
            mock_choice.message.tool_calls = None
            mock_response = MagicMock()
            mock_response.choices = [mock_choice]
            mock_client.chat.completions.create = AsyncMock(return_value=mock_response)

            chunks = []
            async for chunk in chat_stream(None, user_id, "Test", db, "en"):
                chunks.append(chunk)

            # Last chunk should be done
            last_data = json.loads(chunks[-1].replace("data: ", "").strip())
            assert last_data["type"] == "done"
            assert "session_id" in last_data

    @pytest.mark.asyncio
    async def test_stream_with_tool_calls(self):
        """Tool calls should yield skill, references, streamed content, and done."""
        from app.services.agent_service import chat_stream

        user_id = uuid.uuid4()
        db = AsyncMock()

        async def _execute(stmt, *a, **kw):
            result = MagicMock()
            result.scalars = MagicMock(
                return_value=MagicMock(all=MagicMock(return_value=[]))
            )
            result.scalar_one_or_none = MagicMock(return_value=None)
            return result

        db.execute = AsyncMock(side_effect=_execute)
        db.add = MagicMock()
        db.flush = AsyncMock()

        with patch("app.services.agent_service.client") as mock_client:
            # First call: tool_calls
            tc = MagicMock()
            tc.id = "call_abc"
            tc.function.name = "search_articles"
            tc.function.arguments = '{"query": "AI"}'
            first_choice = MagicMock()
            first_choice.finish_reason = "tool_calls"
            first_choice.message.tool_calls = [tc]
            first_choice.message.content = None
            first_choice.message.model_dump = MagicMock(
                return_value={
                    "role": "assistant",
                    "content": None,
                    "tool_calls": [
                        {
                            "id": "call_abc",
                            "type": "function",
                            "function": {
                                "name": "search_articles",
                                "arguments": '{"query":"AI"}',
                            },
                        }
                    ],
                }
            )
            first_response = MagicMock()
            first_response.choices = [first_choice]

            # Second call: streaming final response
            async def _fake_stream():
                chunk = MagicMock()
                chunk.choices = [MagicMock()]
                chunk.choices[0].delta.content = "Here is a summary."
                yield chunk

            mock_client.chat.completions.create = AsyncMock(
                side_effect=[first_response, _fake_stream()]
            )

            with patch(
                "app.services.agent_service._execute_tool_call", new_callable=AsyncMock
            ) as mock_exec:
                mock_exec.return_value = (
                    "Found articles about AI",
                    [{"id": "1", "title": "Source"}],
                    "search",
                )

                chunks = []
                async for chunk in chat_stream(None, user_id, "Summarize AI", db, "en"):
                    chunks.append(chunk)

                types = []
                for c in chunks:
                    data = json.loads(c.replace("data: ", "").strip())
                    types.append(data["type"])
                assert "skill" in types
                assert "references" in types
                assert "content" in types
                assert "done" in types


# ═══════════════════════════════════════════════════════════════════════
#  5. Session Management Tests
# ═══════════════════════════════════════════════════════════════════════


class TestSessionManagement:
    """Test session CRUD operations."""

    @pytest.mark.asyncio
    async def test_get_sessions(self):
        from app.services.agent_service import get_sessions

        user_id = uuid.uuid4()
        sessions = [
            _FakeChatSession(user_id=user_id, title="Chat about AI"),
            _FakeChatSession(user_id=user_id, title="Finance discussion"),
        ]

        db = AsyncMock()
        result = MagicMock()
        result.scalars = MagicMock(
            return_value=MagicMock(all=MagicMock(return_value=sessions))
        )
        db.execute = AsyncMock(return_value=result)

        session_list = await get_sessions(user_id, db, limit=20, offset=0)
        assert len(session_list) == 2
        assert session_list[0]["title"] == "Chat about AI"
        assert "id" in session_list[0]
        assert "message_count" in session_list[0]

    @pytest.mark.asyncio
    async def test_get_session_messages(self):
        from app.services.agent_service import get_session_messages

        user_id = uuid.uuid4()
        session = _FakeChatSession(user_id=user_id)
        messages = [
            _FakeChatMessage(role="user", content="What's trending?"),
            _FakeChatMessage(
                role="assistant", content="Here are trends...", skill_used="trends"
            ),
        ]

        db = AsyncMock()
        call_count = {"n": 0}

        async def _execute(stmt, *a, **kw):
            call_count["n"] += 1
            result = MagicMock()
            if call_count["n"] == 1:
                result.scalar_one_or_none = MagicMock(return_value=session)
            else:
                result.scalars = MagicMock(
                    return_value=MagicMock(all=MagicMock(return_value=messages))
                )
            return result

        db.execute = AsyncMock(side_effect=_execute)

        msg_list = await get_session_messages(session.id, user_id, db)
        assert msg_list is not None
        assert len(msg_list) == 2
        assert msg_list[0]["role"] == "user"
        assert msg_list[1]["skill_used"] == "trends"

    @pytest.mark.asyncio
    async def test_get_session_messages_not_found(self):
        from app.services.agent_service import get_session_messages

        user_id = uuid.uuid4()
        db = AsyncMock()
        result = MagicMock()
        result.scalar_one_or_none = MagicMock(return_value=None)
        db.execute = AsyncMock(return_value=result)

        msg_list = await get_session_messages(uuid.uuid4(), user_id, db)
        assert msg_list is None

    @pytest.mark.asyncio
    async def test_delete_session(self):
        from app.services.agent_service import delete_session

        user_id = uuid.uuid4()
        session = _FakeChatSession(user_id=user_id)

        db = AsyncMock()
        result = MagicMock()
        result.scalar_one_or_none = MagicMock(return_value=session)
        db.execute = AsyncMock(return_value=result)
        db.delete = AsyncMock()

        ok = await delete_session(session.id, user_id, db)
        assert ok is True
        db.delete.assert_called_once_with(session)

    @pytest.mark.asyncio
    async def test_delete_session_not_found(self):
        from app.services.agent_service import delete_session

        user_id = uuid.uuid4()
        db = AsyncMock()
        result = MagicMock()
        result.scalar_one_or_none = MagicMock(return_value=None)
        db.execute = AsyncMock(return_value=result)

        ok = await delete_session(uuid.uuid4(), user_id, db)
        assert ok is False


# ═══════════════════════════════════════════════════════════════════════
#  6. Compute Trends Tests
# ═══════════════════════════════════════════════════════════════════════


class TestComputeTrends:
    """Test the background trend computation."""

    @pytest.mark.asyncio
    async def test_compute_trends_returns_list(self):
        from app.services.agent_service import compute_trends

        db = AsyncMock()
        rows = [
            (
                ["AI", "Technology"],
                "AI news",
                uuid.uuid4(),
                "https://ex.com/1",
                datetime.now(timezone.utc),
            ),
            (
                ["AI"],
                "More AI",
                uuid.uuid4(),
                "https://ex.com/2",
                datetime.now(timezone.utc),
            ),
            (
                ["Finance"],
                "Markets",
                uuid.uuid4(),
                "https://ex.com/3",
                datetime.now(timezone.utc),
            ),
            (
                ["Finance", "AI"],
                "AI finance",
                uuid.uuid4(),
                "https://ex.com/4",
                datetime.now(timezone.utc),
            ),
        ]

        call_count = {"n": 0}

        async def _execute(stmt, *a, **kw):
            call_count["n"] += 1
            result = MagicMock()
            if call_count["n"] == 1:
                result.all = MagicMock(return_value=rows)
            else:
                result.scalar_one_or_none = MagicMock(return_value=None)
            return result

        db.execute = AsyncMock(side_effect=_execute)
        db.add = MagicMock()

        trends = await compute_trends(db)
        assert len(trends) > 0
        # AI should be top trend (3 articles)
        ai_trend = next((t for t in trends if t["topic"] == "AI"), None)
        assert ai_trend is not None
        assert ai_trend["article_count"] == 3

    @pytest.mark.asyncio
    async def test_compute_trends_skips_single_article_topics(self):
        """Topics with only 1 article should not be trends."""
        from app.services.agent_service import compute_trends

        db = AsyncMock()
        rows = [
            (
                ["Rare Topic"],
                "Single article",
                uuid.uuid4(),
                "https://ex.com/1",
                datetime.now(timezone.utc),
            ),
        ]

        async def _execute(stmt, *a, **kw):
            result = MagicMock()
            result.all = MagicMock(return_value=rows)
            result.scalar_one_or_none = MagicMock(return_value=None)
            return result

        db.execute = AsyncMock(side_effect=_execute)
        db.add = MagicMock()

        trends = await compute_trends(db)
        assert len(trends) == 0


# ═══════════════════════════════════════════════════════════════════════
#  7. Language Support Tests
# ═══════════════════════════════════════════════════════════════════════


class TestLanguageSupport:
    """Verify language handling in agent service."""

    def test_language_names_shared_with_ai_service(self):
        """Agent service should use the same LANGUAGE_NAMES as ai_service."""
        from app.services.agent_service import LANGUAGE_NAMES as agent_langs
        from app.services.ai_service import LANGUAGE_NAMES as ai_langs

        assert agent_langs is ai_langs

    def test_all_20_languages_supported(self):
        from app.services.agent_service import LANGUAGE_NAMES

        assert len(LANGUAGE_NAMES) == 20

    def test_en_and_vi_present(self):
        from app.services.agent_service import LANGUAGE_NAMES

        assert "en" in LANGUAGE_NAMES
        assert "vi" in LANGUAGE_NAMES
        assert LANGUAGE_NAMES["en"] == "English"
        assert LANGUAGE_NAMES["vi"] == "Vietnamese"

    def test_unknown_language_fallback(self):
        """Unknown language code should fall back to the code itself."""
        from app.services.agent_service import LANGUAGE_NAMES

        assert LANGUAGE_NAMES.get("xx", "xx") == "xx"


# ═══════════════════════════════════════════════════════════════════════
#  8. Skill Descriptions & API Tests
# ═══════════════════════════════════════════════════════════════════════


class TestSkillDescriptions:
    """Verify SKILL_DESCRIPTIONS covers all implemented skills."""

    def test_all_seven_skills_described(self):
        from app.services.agent_service import SKILL_DESCRIPTIONS

        expected = {
            "summarize",
            "research",
            "discover",
            "trends",
            "newsforge",
            "briefing",
            "deep_analysis",
            "general",
        }
        assert set(SKILL_DESCRIPTIONS.keys()) == expected

    def test_descriptions_are_non_empty_strings(self):
        from app.services.agent_service import SKILL_DESCRIPTIONS

        for skill, desc in SKILL_DESCRIPTIONS.items():
            assert isinstance(desc, str), f"Skill {skill} description is not a string"
            assert len(desc) > 5, f"Skill {skill} has too short description"


# ═══════════════════════════════════════════════════════════════════════
#  9. Reference Building Tests
# ═══════════════════════════════════════════════════════════════════════


class TestBuildRef:
    """Test the _build_ref helper."""

    def test_build_ref_basic(self):
        from app.services.agent_service import _build_ref

        article = _FakeArticle(title="Test", url="https://example.com")
        ref = _build_ref(article)
        assert ref["id"] == str(article.id)
        assert ref["title"] == "Test"
        assert ref["url"] == "https://example.com"

    def test_build_ref_with_source_map(self):
        from app.services.agent_service import _build_ref

        article = _FakeArticle(title="Test")
        source_map = {article.source_id: "Reuters"}
        ref = _build_ref(article, source_map)
        assert ref["source_name"] == "Reuters"

    def test_build_ref_with_thumbnail(self):
        from app.services.agent_service import _build_ref

        article = _FakeArticle(
            title="Test",
            metadata_={"thumbnail_url": "https://img.example.com/thumb.jpg"},
        )
        ref = _build_ref(article)
        assert ref["thumbnail_url"] == "https://img.example.com/thumb.jpg"

    def test_build_ref_with_published_date(self):
        from app.services.agent_service import _build_ref

        dt = datetime(2026, 3, 15, 10, 0, 0, tzinfo=timezone.utc)
        article = _FakeArticle(title="Test", published_at=dt)
        ref = _build_ref(article)
        assert "published_at" in ref
        assert "2026-03-15" in ref["published_at"]


# ═══════════════════════════════════════════════════════════════════════
#  10. Edge Cases & Error Handling
# ═══════════════════════════════════════════════════════════════════════


class TestEdgeCases:
    """Test error paths and edge cases."""

    @pytest.mark.asyncio
    async def test_summarize_api_error_returns_error_message(self):
        """OpenAI API error in summarize returns error message, not crash."""
        from app.services.agent_service import _skill_summarize

        articles = [_FakeArticle()]
        db = _mock_db_with_articles(articles)

        with patch(
            "app.services.agent_service._find_relevant_articles_for_topic",
            new_callable=AsyncMock,
        ) as mock_find:
            mock_find.return_value = articles
            with patch("app.services.agent_service.client") as mock_client:
                mock_client.chat.completions.create = AsyncMock(
                    side_effect=Exception("API timeout")
                )
                text, refs = await _skill_summarize("AI", db, "en")
                assert "Error" in text or "error" in text.lower()

    @pytest.mark.asyncio
    async def test_research_api_error_returns_error_message(self):
        from app.services.agent_service import _skill_research

        articles = [_FakeArticle()]
        db = _mock_db_with_articles(articles)

        with patch(
            "app.services.agent_service._find_relevant_articles_for_topic",
            new_callable=AsyncMock,
        ) as mock_find:
            mock_find.return_value = articles
            with patch("app.services.agent_service.client") as mock_client:
                mock_client.chat.completions.create = AsyncMock(
                    side_effect=Exception("API error")
                )
                text, refs = await _skill_research("Test?", "test", db, "en")
                assert "Error" in text or "error" in text.lower()

    @pytest.mark.asyncio
    async def test_trends_api_error_returns_fallback(self):
        """Trends should return raw data if OpenAI fails."""
        from app.services.agent_service import _skill_trends

        db = AsyncMock()
        rows = [
            (["AI"], "AI news", uuid.uuid4(), "https://ex.com/1"),
            (["AI"], "More AI", uuid.uuid4(), "https://ex.com/2"),
        ]
        result = MagicMock()
        result.all = MagicMock(return_value=rows)
        db.execute = AsyncMock(return_value=result)

        with patch("app.services.agent_service.client") as mock_client:
            mock_client.chat.completions.create = AsyncMock(
                side_effect=Exception("API error")
            )
            text, refs = await _skill_trends(db, "en")
            assert "Trending" in text
            assert "AI" in text

    @pytest.mark.asyncio
    async def test_discover_api_error_returns_error_message(self):
        from app.services.agent_service import _skill_discover

        user_id = uuid.uuid4()
        db = AsyncMock()
        topics_result = MagicMock()
        topics_result.scalars = MagicMock(
            return_value=MagicMock(all=MagicMock(return_value=[["AI"], ["Tech"]]))
        )
        db.execute = AsyncMock(return_value=topics_result)

        with patch("app.services.agent_service.client") as mock_client:
            mock_client.chat.completions.create = AsyncMock(
                side_effect=Exception("API error")
            )
            text, refs = await _skill_discover(user_id, db, "en")
            assert "Error" in text or "error" in text.lower()

    @pytest.mark.asyncio
    async def test_general_api_error_returns_sorry_message(self):
        from app.services.agent_service import _skill_general

        with patch("app.services.agent_service.client") as mock_client:
            mock_client.chat.completions.create = AsyncMock(
                side_effect=Exception("API error")
            )
            text, refs = await _skill_general("Hello", [], "en")
            assert "sorry" in text.lower() or "error" in text.lower()

    def test_keyword_matching_empty_title(self):
        """Articles with None title should not crash."""
        from app.services.agent_service import _keyword_matches_topic

        class _Art:
            title = None
            topics = ["AI"]

        # Should match via topics even with None title
        assert _keyword_matches_topic("AI", _Art())

    def test_keyword_matching_empty_topics(self):
        """Articles with None topics should not crash."""
        from app.services.agent_service import _keyword_matches_topic

        class _Art:
            title = "AI breakthrough"
            topics = None

        # Should match via title
        assert _keyword_matches_topic("AI", _Art())

    def test_keyword_matching_both_none(self):
        """Articles with None title and None topics should return False."""
        from app.services.agent_service import _keyword_matches_topic

        class _NullArticle:
            title = None
            topics = None

        assert not _keyword_matches_topic("AI", _NullArticle())


# ═══════════════════════════════════════════════════════════════════════
#  11. Router System Prompt Tests
# ═══════════════════════════════════════════════════════════════════════


class TestRouterSystemPrompt:
    """Verify the router system prompt contains all skill definitions."""

    def test_router_prompt_mentions_all_skills(self):
        from app.services.agent_service import ROUTER_SYSTEM

        for skill in [
            "summarize",
            "research",
            "discover",
            "trends",
            "newsforge",
            "briefing",
            "general",
        ]:
            assert skill in ROUTER_SYSTEM, f"Skill '{skill}' not in router prompt"

    def test_router_prompt_has_vietnamese_examples(self):
        """Router should handle Vietnamese input."""
        from app.services.agent_service import ROUTER_SYSTEM

        assert "Điều gì" in ROUTER_SYSTEM or "tuần này" in ROUTER_SYSTEM

    def test_router_prompt_has_classification_rules(self):
        from app.services.agent_service import ROUTER_SYSTEM

        assert (
            "CLASSIFICATION RULES" in ROUTER_SYSTEM.upper()
            or "IMPORTANT" in ROUTER_SYSTEM
        )
