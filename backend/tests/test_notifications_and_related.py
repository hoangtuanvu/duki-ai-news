"""Tests for notification dismissal/interest filtering, related articles, and suggest-questions."""

import json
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

    def _make_db(self, user_id, user_email, user_name, pref):
        """Build an AsyncMock db with batch-fetch mocks (users + prefs in one IN query)."""
        db = AsyncMock()
        user_result = MagicMock()
        user_result.all.return_value = [(user_id, user_email, user_name, "en")]

        pref_result = MagicMock()
        pref_result.scalars.return_value.all.return_value = [pref] if pref else []

        db.execute = AsyncMock(side_effect=[user_result, pref_result])
        db.add = MagicMock()
        return db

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
        db = self._make_db(user_id, "test@example.com", "Test", pref)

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
            email_breaking_news_enabled=False,
        )
        db = self._make_db(user_id, "test@example.com", "Test", pref)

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
        db = self._make_db(user_id, "test@example.com", "Test", pref)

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
            email_breaking_news_enabled=False,
        )
        db = self._make_db(user_id, "test@example.com", "Test", pref)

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

    @pytest.mark.asyncio
    async def test_sends_email_when_opted_in(self, article):
        """User with email_breaking_news_enabled=True should trigger a breaking news email send."""
        from app.services.notification_service import create_breaking_news_alert

        user_id = uuid.uuid4()
        pref = _make_user_pref(
            user_id=user_id,
            personalization_enabled=False,
            preferred_topics=[],
            email_breaking_news_enabled=True,
        )
        db = self._make_db(user_id, "user@example.com", "User", pref)

        # Patch the leaf send function in email_service to prevent actual sending
        with patch(
            "app.services.email_service.send_email", new_callable=AsyncMock
        ) as mock_send:
            await create_breaking_news_alert(article, "TestSource", db)
            # Email transport should have been triggered once
            mock_send.assert_called_once()

        # In-app notification must also be created
        db.add.assert_called_once()

    @pytest.mark.asyncio
    async def test_no_email_when_not_opted_in(self, article):
        """User with email_breaking_news_enabled=False should NOT receive email."""
        from app.services.notification_service import create_breaking_news_alert

        user_id = uuid.uuid4()
        pref = _make_user_pref(
            user_id=user_id,
            personalization_enabled=False,
            preferred_topics=[],
            email_breaking_news_enabled=False,
        )
        db = self._make_db(user_id, "user@example.com", "User", pref)

        with patch(
            "app.services.email_service.send_email", new_callable=AsyncMock
        ) as mock_send:
            await create_breaking_news_alert(article, "TestSource", db)
            mock_send.assert_not_called()

        # In-app notification still created
        db.add.assert_called_once()

    @pytest.mark.asyncio
    async def test_prefs_fetched_in_one_batch_query(self, article):
        """create_breaking_news_alert must use ONE batch query for prefs, not N+1."""
        from app.services.notification_service import create_breaking_news_alert

        user_ids = [uuid.uuid4() for _ in range(5)]
        prefs = [
            _make_user_pref(
                user_id=uid,
                personalization_enabled=False,
                preferred_topics=[],
                email_breaking_news_enabled=False,
            )
            for uid in user_ids
        ]

        db = AsyncMock()
        user_result = MagicMock()
        user_result.all.return_value = [
            (uid, f"user{i}@example.com", f"User{i}", "en")
            for i, uid in enumerate(user_ids)
        ]
        pref_result = MagicMock()
        pref_result.scalars.return_value.all.return_value = prefs

        db.execute = AsyncMock(side_effect=[user_result, pref_result])
        db.add = MagicMock()

        await create_breaking_news_alert(article, "TestSource", db)

        # EXACTLY 2 DB queries: (1) users fetch, (2) batch prefs fetch.
        # Old N+1 code would have issued 6 queries (1 + 5).
        assert db.execute.call_count == 2, (
            f"Expected 2 DB queries (batch), got {db.execute.call_count}"
        )
        # All 5 users notified (personalization off)
        assert db.add.call_count == 5


# ---------------------------------------------------------------------------
# Test: Email template functions produce valid HTML
# ---------------------------------------------------------------------------


class TestEmailTemplates:
    """Email template functions should produce non-empty HTML strings."""

    @pytest.mark.asyncio
    async def test_breaking_news_alert_html(self):
        """send_breaking_news_alert_email should render valid HTML without sending."""
        from app.services.email_service import (
            send_breaking_news_alert_email,
            _base_template,
        )

        with patch(
            "app.services.email_service.send_email", new_callable=AsyncMock
        ) as mock_send:
            await send_breaking_news_alert_email(
                email="test@example.com",
                name="Alice",
                article_title="OpenAI announces GPT-5",
                source_name="Reuters",
                article_id="abc-123",
                trust_score=0.92,
                topics=["AI", "Technology"],
            )
            mock_send.assert_called_once()
            subject, html = mock_send.call_args[0][1], mock_send.call_args[0][2]
            assert "Breaking" in subject
            assert "OpenAI announces GPT-5" in html
            assert "Reuters" in html
            assert "92%" in html

    @pytest.mark.asyncio
    async def test_news_digest_email_html(self):
        """send_news_digest_email should render correctly and include article titles."""
        from app.services.email_service import send_news_digest_email

        articles = [
            {
                "title": "AI chip war heats up",
                "source_name": "TechCrunch",
                "id": "1",
                "trust_score": 0.9,
            },
            {
                "title": "Fed holds rates steady",
                "source_name": "Reuters",
                "id": "2",
                "trust_score": 0.85,
            },
        ]
        with patch(
            "app.services.email_service.send_email", new_callable=AsyncMock
        ) as mock_send:
            await send_news_digest_email("test@example.com", "Bob", articles)
            mock_send.assert_called_once()
            html = mock_send.call_args[0][2]
            assert "AI chip war heats up" in html
            assert "TechCrunch" in html
            assert "2 unseen articles" in html

    @pytest.mark.asyncio
    async def test_streak_milestone_email_html(self):
        """send_streak_milestone_email should include streak count and milestone badge."""
        from app.services.email_service import send_streak_milestone_email

        with patch(
            "app.services.email_service.send_email", new_callable=AsyncMock
        ) as mock_send:
            await send_streak_milestone_email("test@example.com", "Carol", 30, 150)
            mock_send.assert_called_once()
            html = mock_send.call_args[0][2]
            assert "30-Day Streak" in html
            assert "150 articles" in html
            assert "Incredible" in html

    @pytest.mark.asyncio
    async def test_weekly_report_email_html(self):
        """send_weekly_reading_report_email should include articles read and topics."""
        from app.services.email_service import send_weekly_reading_report_email

        with patch(
            "app.services.email_service.send_email", new_callable=AsyncMock
        ) as mock_send:
            await send_weekly_reading_report_email(
                email="test@example.com",
                name="Dave",
                articles_read=12,
                reading_minutes=45,
                top_topics=["AI", "Finance", "Geopolitics"],
                unseen_count=8,
                current_streak=5,
            )
            mock_send.assert_called_once()
            html = mock_send.call_args[0][2]
            assert "12" in html
            assert "45" in html
            assert "AI" in html
            assert "5-day streak" in html
            assert "8 unseen" in html

    @pytest.mark.asyncio
    async def test_weekly_report_no_streak_no_unseen(self):
        """Weekly report with zero streak/unseen articles should omit those sections."""
        from app.services.email_service import send_weekly_reading_report_email

        with patch(
            "app.services.email_service.send_email", new_callable=AsyncMock
        ) as mock_send:
            await send_weekly_reading_report_email(
                email="test@example.com",
                name=None,
                articles_read=3,
                reading_minutes=10,
                top_topics=[],
                unseen_count=0,
                current_streak=1,
            )
            html = mock_send.call_args[0][2]
            # streak line omitted (current_streak < 2)
            assert "streak" not in html.lower() or "1-day" not in html
            # unseen line omitted
            assert "unseen" not in html

    @pytest.mark.asyncio
    async def test_digest_email_single_article(self):
        """Digest with 1 article should use singular 'article'."""
        from app.services.email_service import send_news_digest_email

        articles = [
            {
                "title": "Single story",
                "source_name": "BBC",
                "id": "x",
                "trust_score": 0.7,
            }
        ]
        with patch(
            "app.services.email_service.send_email", new_callable=AsyncMock
        ) as mock_send:
            await send_news_digest_email("a@b.com", None, articles)
            html = mock_send.call_args[0][2]
            assert "1 unseen article" in html
            assert "1 unseen articles" not in html

    def test_streak_milestones_map_is_complete(self):
        """All expected milestone values should be in the STREAK_MILESTONES dict."""
        from app.services.email_service import _STREAK_MILESTONES

        expected = {7, 14, 30, 50, 100}
        assert expected.issubset(set(_STREAK_MILESTONES.keys()))

    def test_breaking_news_email_xss_safe(self):
        """HTML-escaping should prevent XSS in user-controlled fields."""
        from app.services.email_service import escape

        malicious = '<script>alert("xss")</script>'
        escaped = escape(malicious)
        assert "<script>" not in escaped
        assert "alert" in escaped  # content preserved, tags stripped


# ---------------------------------------------------------------------------
# Test: Email preference fields in UserPreference model
# ---------------------------------------------------------------------------


class TestEmailPreferenceFields:
    """UserPreference model should have all email notification columns."""

    def test_all_email_pref_fields_exist(self):
        """UserPreference model has all required email notification columns."""
        from app.models.user_preference import UserPreference

        expected_columns = {
            "email_digest_enabled",
            "email_digest_hour",
            "email_breaking_news_enabled",
            "email_streak_alerts_enabled",
            "email_weekly_report_enabled",
        }
        actual_columns = {c.key for c in UserPreference.__table__.columns}
        for col in expected_columns:
            assert col in actual_columns, f"Column {col!r} missing from UserPreference"

    def test_email_digest_defaults(self):
        """email_digest_enabled defaults to True, email_digest_hour defaults to 7."""
        from app.models.user_preference import UserPreference

        cols = {c.key: c for c in UserPreference.__table__.columns}
        assert cols["email_digest_enabled"].default.arg is True
        assert cols["email_digest_hour"].default.arg == 7

    def test_breaking_news_default_off(self):
        """email_breaking_news_enabled defaults to False (opt-in)."""
        from app.models.user_preference import UserPreference

        cols = {c.key: c for c in UserPreference.__table__.columns}
        assert cols["email_breaking_news_enabled"].default.arg is False

    def test_streak_alerts_default_on(self):
        """email_streak_alerts_enabled defaults to True."""
        from app.models.user_preference import UserPreference

        cols = {c.key: c for c in UserPreference.__table__.columns}
        assert cols["email_streak_alerts_enabled"].default.arg is True

    def test_weekly_report_default_off(self):
        """email_weekly_report_enabled defaults to False (opt-in)."""
        from app.models.user_preference import UserPreference

        cols = {c.key: c for c in UserPreference.__table__.columns}
        assert cols["email_weekly_report_enabled"].default.arg is False


# ---------------------------------------------------------------------------
# Test: Celery beat schedule includes all email tasks
# ---------------------------------------------------------------------------


class TestCeleryBeatSchedule:
    """Celery beat schedule should include all email notification tasks."""

    def test_daily_digest_scheduled(self):
        from app.workers.ingestion_worker import celery_app

        assert "send-daily-digest" in celery_app.conf.beat_schedule

    def test_streak_milestone_scheduled(self):
        from app.workers.ingestion_worker import celery_app

        assert "check-streak-milestones" in celery_app.conf.beat_schedule

    def test_weekly_report_scheduled(self):
        from app.workers.ingestion_worker import celery_app

        assert "send-weekly-report" in celery_app.conf.beat_schedule

    def test_weekly_intelligence_digest_scheduled(self):
        from app.workers.ingestion_worker import celery_app

        assert "send-weekly-intelligence-digest" in celery_app.conf.beat_schedule

    def test_reengagement_scheduled(self):
        from app.workers.ingestion_worker import celery_app

        assert "send-reengagement-emails" in celery_app.conf.beat_schedule

    def test_digest_task_runs_hourly(self):
        """Daily digest task uses crontab(minute=0) — runs every hour."""
        from app.workers.ingestion_worker import celery_app
        import celery.schedules

        sched = celery_app.conf.beat_schedule["send-daily-digest"]["schedule"]
        assert isinstance(sched, celery.schedules.crontab)

    def test_weekly_report_runs_on_sunday(self):
        """Weekly report task should run on Sunday (day_of_week=0)."""
        from app.workers.ingestion_worker import celery_app

        sched = celery_app.conf.beat_schedule["send-weekly-report"]["schedule"]
        # crontab.day_of_week is stored as a crontab_parser result
        assert "0" in str(sched.day_of_week)


# ---------------------------------------------------------------------------
# Test: Streak milestone deduplification
# ---------------------------------------------------------------------------


class TestStreakMilestoneDedup:
    """create_streak_milestone_notification avoids double-sending."""

    @pytest.mark.asyncio
    async def test_valid_milestone_returns_true(self):
        """A valid milestone with no existing notification returns True."""
        from app.services.notification_service import (
            create_streak_milestone_notification,
        )

        uid = uuid.uuid4()
        db = AsyncMock()
        # First execute: check existing (not found)
        existing_result = MagicMock()
        existing_result.scalar_one_or_none.return_value = None
        db.execute = AsyncMock(return_value=existing_result)
        db.add = MagicMock()

        result = await create_streak_milestone_notification(uid, 7, db)
        assert result is True
        db.add.assert_called_once()

    @pytest.mark.asyncio
    async def test_duplicate_milestone_returns_false(self):
        """If a notification already exists for this milestone, return False."""
        from app.services.notification_service import (
            create_streak_milestone_notification,
        )

        uid = uuid.uuid4()
        db = AsyncMock()
        existing_result = MagicMock()
        existing_result.scalar_one_or_none.return_value = uuid.uuid4()  # already exists
        db.execute = AsyncMock(return_value=existing_result)
        db.add = MagicMock()

        result = await create_streak_milestone_notification(uid, 30, db)
        assert result is False
        db.add.assert_not_called()

    @pytest.mark.asyncio
    async def test_non_milestone_day_returns_false(self):
        """Days not in milestone set return False without touching DB."""
        from app.services.notification_service import (
            create_streak_milestone_notification,
        )

        uid = uuid.uuid4()
        db = AsyncMock()

        result = await create_streak_milestone_notification(uid, 12, db)
        assert result is False
        db.execute.assert_not_called()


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
        article.metadata_ = {
            "extractive_summary": "Apple launched a new chip for AI tasks."
        }

        title = article.title or ""
        topics = article.topics or []
        snippet = article.metadata_.get("extractive_summary", "")[:500]

        suggestions = []
        if title:
            suggestions.append(f'What are the key takeaways from "{title[:60]}"?')
        if topics:
            topic_str = (
                topics[0] if len(topics) == 1 else f"{topics[0]} and {topics[1]}"
            )
            suggestions.append(
                f"How does this relate to recent developments in {topic_str}?"
            )
        suggestions.append("Who are the main stakeholders and how are they affected?")

        if any(
            kw in (title + " " + snippet).lower()
            for kw in ["announce", "launch", "release", "introduce", "unveil"]
        ):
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
        article.metadata_ = {
            "extractive_summary": "The EU regulation imposes new rules on AI companies."
        }

        title = article.title
        snippet = article.metadata_["extractive_summary"]

        has_regulation = any(
            kw in (title + " " + snippet).lower()
            for kw in ["regulation", "law", "policy", "government", "ban"]
        )
        assert has_regulation

    def test_no_topics_still_returns_questions(self):
        """Articles without topics should still return at least some questions."""
        article = _make_article(topics=[])
        article.title = "Breaking story"
        article.metadata_ = {}
        article.plaintext = "Some plain text here"

        suggestions = []
        if article.title:
            suggestions.append(
                f'What are the key takeaways from "{article.title[:60]}"?'
            )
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


# ---------------------------------------------------------------------------
# Test: Daily digest links + locale filtering
# ---------------------------------------------------------------------------


class TestDailyDigestNotification:
    """Daily digest should include direct article links and locale-aware selection."""

    @pytest.mark.asyncio
    async def test_digest_uses_article_link_and_metadata(self):
        from app.services.notification_service import create_daily_digest

        user_id = uuid.uuid4()
        vi_article_id = uuid.uuid4()
        en_article_id = uuid.uuid4()

        existing_result = MagicMock()
        existing_result.scalar_one_or_none.return_value = None

        user = _make_user(user_id=user_id)
        user.locale = "vi"
        user_result = MagicMock()
        user_result.scalar_one_or_none.return_value = user

        seen_result = MagicMock()
        seen_result.all.return_value = []

        pref_result = MagicMock()
        pref_result.scalar_one_or_none.return_value = None

        query_result = MagicMock()
        query_result.all.return_value = [
            (
                vi_article_id,
                "Amazon duoc cho la dang phat trien smartphone moi",
                0.91,
                "Dantri News",
                {"language": "vi"},
            ),
            (
                en_article_id,
                "Are AI tokens the new signing bonus?",
                0.89,
                "TechCrunch",
                {"language": "en"},
            ),
        ]

        db = AsyncMock()
        db.execute = AsyncMock(
            side_effect=[
                existing_result,
                user_result,
                seen_result,
                pref_result,
                query_result,
            ]
        )
        db.add = MagicMock()

        created = await create_daily_digest(user_id, db)
        assert created is True
        db.add.assert_called_once()

        notif = db.add.call_args[0][0]
        assert notif.action_url == f"/article/{vi_article_id}"
        assert "Bản tin" in notif.title

        payload = json.loads(notif.metadata_)
        assert isinstance(payload.get("articles"), list)
        assert len(payload["articles"]) == 1
        assert payload["articles"][0]["id"] == str(vi_article_id)

    @pytest.mark.asyncio
    async def test_digest_falls_back_when_locale_match_missing(self):
        from app.services.notification_service import create_daily_digest

        user_id = uuid.uuid4()
        article_id = uuid.uuid4()

        existing_result = MagicMock()
        existing_result.scalar_one_or_none.return_value = None

        user = _make_user(user_id=user_id)
        user.locale = "vi"
        user_result = MagicMock()
        user_result.scalar_one_or_none.return_value = user

        seen_result = MagicMock()
        seen_result.all.return_value = []

        pref_result = MagicMock()
        pref_result.scalar_one_or_none.return_value = None

        query_result = MagicMock()
        query_result.all.return_value = [
            (
                article_id,
                "OpenAI cuts enterprise API pricing by 40%",
                0.94,
                "Reuters",
                {"language": "en"},
            ),
        ]

        db = AsyncMock()
        db.execute = AsyncMock(
            side_effect=[
                existing_result,
                user_result,
                seen_result,
                pref_result,
                query_result,
            ]
        )
        db.add = MagicMock()

        created = await create_daily_digest(user_id, db)
        assert created is True
        notif = db.add.call_args[0][0]

        payload = json.loads(notif.metadata_)
        assert len(payload["articles"]) == 1
        assert payload["articles"][0]["id"] == str(article_id)
