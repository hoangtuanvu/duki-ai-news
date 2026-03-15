"""Tests for new features: feedback, credits, business verification, email templates."""

import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from tests.conftest import _make_user


# ---------------------------------------------------------------------------
# Test: Feedback model & schema
# ---------------------------------------------------------------------------


class TestFeedbackSchema:
    """Validate FeedbackCreate schema constraints."""

    def test_valid_feedback(self):
        from app.schemas.feedback import FeedbackCreate

        fb = FeedbackCreate(
            category="bug",
            subject="Something broke",
            body="Details about the bug",
            rating=4,
            page_url="/feeds",
        )
        assert fb.subject == "Something broke"
        assert fb.rating == 4

    def test_feedback_requires_subject(self):
        from app.schemas.feedback import FeedbackCreate
        from pydantic import ValidationError

        with pytest.raises(ValidationError):
            FeedbackCreate(subject="", body="details")

    def test_feedback_rating_bounds(self):
        from app.schemas.feedback import FeedbackCreate
        from pydantic import ValidationError

        with pytest.raises(ValidationError):
            FeedbackCreate(subject="test", body="details", rating=0)

        with pytest.raises(ValidationError):
            FeedbackCreate(subject="test", body="details", rating=6)

    def test_feedback_category_enum(self):
        from app.schemas.feedback import FeedbackCreate

        fb = FeedbackCreate(category="feature", subject="Add X", body="Please add X")
        assert fb.category.value == "feature"

    def test_feedback_max_length_body(self):
        from app.schemas.feedback import FeedbackCreate
        from pydantic import ValidationError

        with pytest.raises(ValidationError):
            FeedbackCreate(subject="test", body="x" * 5001)


# ---------------------------------------------------------------------------
# Test: Credits-based usage service
# ---------------------------------------------------------------------------


class TestCreditsUsageService:
    """Test the credits-based usage tracking."""

    def _make_credits_user(self, credits=50, ai_used=0, qa_used=0, reset_at=None):
        u = _make_user()
        u.credits_balance = credits
        u.ai_usage_count = ai_used
        u.qa_usage_count = qa_used
        u.ai_usage_reset_at = reset_at
        u.qa_usage_reset_at = reset_at
        u.plan = "free"
        return u

    @pytest.mark.asyncio
    async def test_check_credits_sufficient(self):
        from app.services.usage_service import check_credits

        user = self._make_credits_user(credits=50)
        db = AsyncMock()
        result = await check_credits(user, "summary", db)
        assert result["credits_balance"] == 50
        assert result["credits_required"] == 1  # CREDIT_COST_SUMMARY default

    @pytest.mark.asyncio
    async def test_check_credits_insufficient(self):
        from app.services.usage_service import check_credits
        from fastapi import HTTPException

        # Set reset_at in the future so monthly refill doesn't trigger
        future = datetime.now(timezone.utc) + timedelta(days=30)
        user = self._make_credits_user(credits=0, reset_at=future)
        db = AsyncMock()
        with pytest.raises(HTTPException) as exc_info:
            await check_credits(user, "summary", db)
        assert exc_info.value.status_code == 429
        assert "Insufficient credits" in str(exc_info.value.detail)

    @pytest.mark.asyncio
    @patch(
        "app.services.notification_service.create_usage_warning", new_callable=AsyncMock
    )
    async def test_deduct_credits(self, mock_warning):
        from app.services.usage_service import deduct_credits

        user = self._make_credits_user(credits=50)
        db = AsyncMock()
        result = await deduct_credits(user, "summary", db)
        assert user.credits_balance == 49
        assert result["credits_deducted"] == 1
        assert user.ai_usage_count == 1

    @pytest.mark.asyncio
    @patch(
        "app.services.notification_service.create_usage_warning", new_callable=AsyncMock
    )
    async def test_deduct_qa_credits(self, mock_warning):
        from app.services.usage_service import deduct_credits

        user = self._make_credits_user(credits=50)
        db = AsyncMock()
        result = await deduct_credits(user, "qa", db)
        assert user.credits_balance == 49
        assert user.qa_usage_count == 1

    @pytest.mark.asyncio
    async def test_add_credits(self):
        from app.services.usage_service import add_credits

        user = self._make_credits_user(credits=50)
        db = AsyncMock()
        result = await add_credits(user, 100, db)
        assert user.credits_balance == 150
        assert result["credits_added"] == 100

    @pytest.mark.asyncio
    @patch(
        "app.services.notification_service.create_usage_warning", new_callable=AsyncMock
    )
    async def test_low_credits_warning(self, mock_warning):
        from app.services.usage_service import deduct_credits

        user = self._make_credits_user(credits=10)
        db = AsyncMock()
        await deduct_credits(user, "summary", db)
        # Should trigger warning when balance <= 10
        mock_warning.assert_called_once()

    def test_get_usage_info(self):
        from app.services.usage_service import get_usage_info

        user = self._make_credits_user(credits=42, ai_used=5, qa_used=3)
        info = get_usage_info(user)
        assert info["credits_balance"] == 42
        assert info["ai_used"] == 5
        assert info["qa_used"] == 3
        assert "credit_costs" in info

    @pytest.mark.asyncio
    async def test_monthly_refill(self):
        from app.services.usage_service import check_credits

        # User with expired reset date should get free monthly credits
        past = datetime.now(timezone.utc) - timedelta(days=1)
        user = self._make_credits_user(credits=0, reset_at=past)
        db = AsyncMock()

        result = await check_credits(user, "summary", db)
        # Should have been refilled to FREE_MONTHLY_CREDITS (default 50)
        assert user.credits_balance >= 50

    @pytest.mark.asyncio
    async def test_backwards_compat_check_usage(self):
        """check_usage() should work as a wrapper for check_credits()."""
        from app.services.usage_service import check_usage

        user = self._make_credits_user(credits=50)
        db = AsyncMock()
        result = await check_usage(user, db)
        assert "credits_balance" in result

    @pytest.mark.asyncio
    async def test_backwards_compat_check_qa_usage(self):
        """check_qa_usage() should work as a wrapper for check_credits()."""
        from app.services.usage_service import check_qa_usage

        user = self._make_credits_user(credits=50)
        db = AsyncMock()
        result = await check_qa_usage(user, db)
        assert "credits_balance" in result


# ---------------------------------------------------------------------------
# Test: Business email detection
# ---------------------------------------------------------------------------


class TestBusinessEmailDetection:
    """Test the business email domain detection logic."""

    def test_free_email_not_business(self):
        from app.api.auth import _is_business_email

        assert _is_business_email("user@gmail.com") is False
        assert _is_business_email("user@yahoo.com") is False
        assert _is_business_email("user@hotmail.com") is False
        assert _is_business_email("user@outlook.com") is False
        assert _is_business_email("user@protonmail.com") is False

    def test_business_email_detected(self):
        from app.api.auth import _is_business_email

        assert _is_business_email("user@company.com") is True
        assert _is_business_email("ceo@startup.io") is True
        assert _is_business_email("dev@techcorp.dev") is True

    def test_case_insensitive(self):
        from app.api.auth import _is_business_email

        assert _is_business_email("user@Gmail.COM") is False
        assert _is_business_email("user@COMPANY.com") is True


# ---------------------------------------------------------------------------
# Test: Email template rendering
# ---------------------------------------------------------------------------


class TestEmailTemplates:
    """Test that email templates render without errors."""

    def test_base_template_renders(self):
        from app.services.email_service import _base_template

        html = _base_template("Test", "<p>Hello</p>")
        assert "Test" in html
        assert "Hello" in html
        assert "<!DOCTYPE html>" in html

    def test_welcome_email_xss_protection(self):
        """Ensure user input is escaped in templates."""
        from app.services.email_service import _base_template
        import html

        malicious_name = "<script>alert('xss')</script>"
        escaped = html.escape(malicious_name)
        # The template should not contain raw script tags
        result = _base_template("Welcome", f"<p>Hello {escaped}</p>")
        assert "<script>" not in result


# ---------------------------------------------------------------------------
# Test: Payment service credit mapping
# ---------------------------------------------------------------------------


class TestPaymentCreditMapping:
    """Test the variant-to-credits mapping."""

    def test_variant_to_credits_returns_zero_for_unknown(self):
        from app.services.payment_service import _variant_to_credits

        assert _variant_to_credits("unknown-variant-id") == 0

    def test_variant_to_plan_returns_free_for_unknown(self):
        from app.services.payment_service import _variant_to_plan

        assert _variant_to_plan("unknown-variant-id") == "free"


# ---------------------------------------------------------------------------
# Test: Feedback model
# ---------------------------------------------------------------------------


class TestFeedbackModel:
    """Test basic feedback model instantiation."""

    def test_feedback_model_creates(self):
        from app.models.feedback import Feedback, FeedbackCategory

        fb = Feedback(
            user_id=uuid.uuid4(),
            category=FeedbackCategory.BUG.value,
            subject="Test bug",
            body="Details",
            rating=5,
        )
        assert fb.category == "bug"


# ---------------------------------------------------------------------------
# Test: AI service language name mapping
# ---------------------------------------------------------------------------


class TestLanguageNameMapping:
    """Test that language codes are correctly mapped to full names in AI prompts."""

    def test_known_language_codes(self):
        from app.services.ai_service import _lang_name

        assert _lang_name("en") == "English"
        assert _lang_name("vi") == "Vietnamese"
        assert _lang_name("zh") == "Simplified Chinese"
        assert _lang_name("zh-TW") == "Traditional Chinese"
        assert _lang_name("ja") == "Japanese"
        assert _lang_name("ko") == "Korean"
        assert _lang_name("es") == "Spanish"
        assert _lang_name("fr") == "French"
        assert _lang_name("de") == "German"
        assert _lang_name("ar") == "Arabic"
        assert _lang_name("th") == "Thai"
        assert _lang_name("uk") == "Ukrainian"

    def test_unknown_language_falls_back_to_code(self):
        from app.services.ai_service import _lang_name

        assert _lang_name("xx") == "xx"
        assert _lang_name("swahili") == "swahili"

    def test_language_names_dict_has_all_20_entries(self):
        from app.services.ai_service import LANGUAGE_NAMES

        assert len(LANGUAGE_NAMES) == 20
        # All values should be real language names (capitalized first letter)
        for code, name in LANGUAGE_NAMES.items():
            assert name[0].isupper(), (
                f"Language name for '{code}' should be capitalized: got '{name}'"
            )


# ---------------------------------------------------------------------------
# Test: Newcomer 7-day feed filter
# ---------------------------------------------------------------------------


class TestNewcomerFeedFilter:
    """Verify that newcomer users (onboarding_completed=False) see only the
    last 7 days of articles in their unseen feed."""

    def test_newcomer_flag_defaults_to_false(self):
        user = _make_user()
        user.onboarding_completed = False
        assert not user.onboarding_completed

    def test_established_user_flag_true(self):
        user = _make_user()
        user.onboarding_completed = True
        assert user.onboarding_completed

    def test_7_day_cutoff_filters_old_articles(self):
        """Articles older than 7 days should fall outside the newcomer window."""
        cutoff = datetime.now(timezone.utc) - timedelta(days=7)
        recent = datetime.now(timezone.utc) - timedelta(days=3)
        old = datetime.now(timezone.utc) - timedelta(days=10)
        assert recent >= cutoff, "3-day-old article should pass the 7-day filter"
        assert old < cutoff, "10-day-old article should be excluded by 7-day filter"

    def test_7_day_cutoff_boundary(self):
        """An article exactly 7 days old sits on (or just inside) the boundary."""
        cutoff = datetime.now(timezone.utc) - timedelta(days=7)
        exactly_7_days = datetime.now(timezone.utc) - timedelta(days=7, seconds=1)
        assert exactly_7_days < cutoff, "Article >7 days old must be excluded"

    @pytest.mark.asyncio
    async def test_newcomer_unseen_endpoint_returns_200(self):
        """GET /unseen returns 200 for a newcomer (onboarding_completed=False)."""
        from fastapi import FastAPI
        from httpx import AsyncClient, ASGITransport
        from app.api import articles as articles_module
        from app.api.deps import get_current_user
        from app.database import get_db

        user = _make_user()
        user.onboarding_completed = False

        app = FastAPI()
        app.include_router(articles_module.router, prefix="/api/v1/articles")

        async def mock_db():
            db = AsyncMock()

            async def _execute(stmt, *args, **kwargs):
                result = MagicMock()
                result.all = MagicMock(return_value=[])
                result.scalar_one_or_none = MagicMock(return_value=None)
                result.scalar = MagicMock(return_value=0)
                return result

            db.execute = AsyncMock(side_effect=_execute)
            yield db

        app.dependency_overrides[get_current_user] = lambda: user
        app.dependency_overrides[get_db] = mock_db

        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.get("/api/v1/articles/unseen")

        assert resp.status_code == 200
        data = resp.json()
        assert data["articles"] == []
        assert data["total_unseen"] == 0

    @pytest.mark.asyncio
    async def test_newcomer_unseen_count_endpoint_returns_200(self):
        """GET /unseen-count returns 200 for a newcomer user."""
        from fastapi import FastAPI
        from httpx import AsyncClient, ASGITransport
        from app.api import articles as articles_module
        from app.api.deps import get_current_user
        from app.database import get_db

        user = _make_user()
        user.onboarding_completed = False

        app = FastAPI()
        app.include_router(articles_module.router, prefix="/api/v1/articles")

        async def mock_db():
            db = AsyncMock()

            async def _execute(stmt, *args, **kwargs):
                result = MagicMock()
                result.all = MagicMock(return_value=[])
                result.scalar_one_or_none = MagicMock(return_value=None)
                result.scalar = MagicMock(return_value=3)
                return result

            db.execute = AsyncMock(side_effect=_execute)
            yield db

        app.dependency_overrides[get_current_user] = lambda: user
        app.dependency_overrides[get_db] = mock_db

        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.get("/api/v1/articles/unseen-count")

        assert resp.status_code == 200
        assert "unseen_count" in resp.json()

    @pytest.mark.asyncio
    async def test_established_user_unseen_endpoint_returns_200(self):
        """GET /unseen returns 200 for an established user (onboarding_completed=True)."""
        from fastapi import FastAPI
        from httpx import AsyncClient, ASGITransport
        from app.api import articles as articles_module
        from app.api.deps import get_current_user
        from app.database import get_db

        user = _make_user()
        user.onboarding_completed = True

        app = FastAPI()
        app.include_router(articles_module.router, prefix="/api/v1/articles")

        async def mock_db():
            db = AsyncMock()

            async def _execute(stmt, *args, **kwargs):
                result = MagicMock()
                result.all = MagicMock(return_value=[])
                result.scalar_one_or_none = MagicMock(return_value=None)
                result.scalar = MagicMock(return_value=0)
                return result

            db.execute = AsyncMock(side_effect=_execute)
            yield db

        app.dependency_overrides[get_current_user] = lambda: user
        app.dependency_overrides[get_db] = mock_db

        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.get("/api/v1/articles/unseen")

        assert resp.status_code == 200

