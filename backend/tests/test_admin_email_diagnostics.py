"""Tests for admin email delivery diagnostic endpoint logic."""

import uuid
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock

import pytest

from tests.conftest import _make_user, _make_user_pref


class TestAdminEmailDiagnostics:
    @pytest.mark.asyncio
    async def test_digest_diagnostic_reports_hour_mismatch_and_no_unseen(self):
        from app.api import admin as admin_api

        admin_user = _make_user()
        admin_user.is_admin = True

        target_user = _make_user(user_id=uuid.uuid4())
        target_user.email_verified = True
        target_user.locale = "en"

        # Force hour mismatch deterministically.
        mismatched_hour = (datetime.now(timezone.utc).hour + 1) % 24
        pref = _make_user_pref(
            user_id=target_user.id,
            email_digest_enabled=True,
            email_digest_hour=mismatched_hour,
        )

        user_result = MagicMock()
        user_result.scalar_one_or_none.return_value = target_user

        pref_result = MagicMock()
        pref_result.scalar_one_or_none.return_value = pref

        seen_result = MagicMock()
        seen_result.all.return_value = []

        unseen_count_result = MagicMock()
        unseen_count_result.scalar_one.return_value = 0

        db = AsyncMock()
        db.execute = AsyncMock(
            side_effect=[user_result, pref_result, seen_result, unseen_count_result]
        )

        result = await admin_api.admin_email_delivery_diagnostic(
            user_id=str(target_user.id),
            email_type="digest",
            current_user=admin_user,
            db=db,
        )

        assert result["can_send_now"] is False
        assert "no_unseen_articles" in result["reasons"]
        assert "hour_mismatch" in result["reasons"]

    @pytest.mark.asyncio
    async def test_digest_diagnostic_reports_transport_missing(self, monkeypatch):
        from app.api import admin as admin_api

        admin_user = _make_user()
        admin_user.is_admin = True

        target_user = _make_user(user_id=uuid.uuid4())
        target_user.email_verified = True
        target_user.locale = "vi"

        pref = _make_user_pref(
            user_id=target_user.id,
            email_digest_enabled=True,
            email_digest_hour=7,
        )

        user_result = MagicMock()
        user_result.scalar_one_or_none.return_value = target_user

        pref_result = MagicMock()
        pref_result.scalar_one_or_none.return_value = pref

        seen_result = MagicMock()
        seen_result.all.return_value = []

        unseen_count_result = MagicMock()
        unseen_count_result.scalar_one.return_value = 3

        db = AsyncMock()
        db.execute = AsyncMock(
            side_effect=[user_result, pref_result, seen_result, unseen_count_result]
        )

        monkeypatch.setattr(admin_api.settings, "GMAIL_REFRESH_TOKEN", "")
        monkeypatch.setattr(admin_api.settings, "SMTP_HOST", "")

        result = await admin_api.admin_email_delivery_diagnostic(
            user_id=str(target_user.id),
            email_type="digest",
            current_user=admin_user,
            db=db,
        )

        assert result["can_send_now"] is False
        assert "transport_missing" in result["reasons"]

    @pytest.mark.asyncio
    async def test_digest_diagnostic_reports_missing_gmail_oauth(self, monkeypatch):
        from app.api import admin as admin_api

        admin_user = _make_user()
        admin_user.is_admin = True

        target_user = _make_user(user_id=uuid.uuid4())
        target_user.email_verified = True
        target_user.locale = "en"

        pref = _make_user_pref(
            user_id=target_user.id,
            email_digest_enabled=True,
            email_digest_hour=datetime.now(timezone.utc).hour,
        )

        user_result = MagicMock()
        user_result.scalar_one_or_none.return_value = target_user

        pref_result = MagicMock()
        pref_result.scalar_one_or_none.return_value = pref

        seen_result = MagicMock()
        seen_result.all.return_value = []

        unseen_count_result = MagicMock()
        unseen_count_result.scalar_one.return_value = 1

        db = AsyncMock()
        db.execute = AsyncMock(
            side_effect=[user_result, pref_result, seen_result, unseen_count_result]
        )

        monkeypatch.setattr(admin_api.settings, "GMAIL_REFRESH_TOKEN", "token-present")
        monkeypatch.setattr(admin_api.settings, "GOOGLE_CLIENT_ID", "")
        monkeypatch.setattr(admin_api.settings, "GOOGLE_CLIENT_SECRET", "")
        monkeypatch.setattr(admin_api.settings, "SMTP_HOST", "")

        result = await admin_api.admin_email_delivery_diagnostic(
            user_id=str(target_user.id),
            email_type="digest",
            current_user=admin_user,
            db=db,
        )

        assert result["can_send_now"] is False
        assert "transport_missing" in result["reasons"]
        assert "gmail_oauth_missing" in result["reasons"]
        assert result["context"]["gmail_token_present"] is True
        assert result["context"]["gmail_oauth_ready"] is False
        assert result["context"]["active_transport"] == "none"

    @pytest.mark.asyncio
    async def test_non_admin_cannot_access_diagnostic(self):
        from app.api import admin as admin_api
        from fastapi import HTTPException

        non_admin = _make_user()
        non_admin.is_admin = False

        db = AsyncMock()

        with pytest.raises(HTTPException) as exc:
            await admin_api.admin_email_delivery_diagnostic(
                user_id=str(uuid.uuid4()),
                email_type="digest",
                current_user=non_admin,
                db=db,
            )

        assert exc.value.status_code == 403
