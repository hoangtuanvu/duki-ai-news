import uuid
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException

from tests.conftest import _make_user


class _ScalarResult:
    def __init__(self, value):
        self._value = value

    def scalar_one_or_none(self):
        return self._value


class TestAuthLocalRegistration:
    @pytest.mark.asyncio
    async def test_register_does_not_branch_by_email_domain(self, monkeypatch):
        from app.api.auth import register
        from app.schemas.auth import UserCreate

        monkeypatch.setattr("app.api.auth.settings.EMAIL_VERIFICATION_ENABLED", False)
        monkeypatch.setattr("app.api.auth.settings.SMTP_HOST", "")
        monkeypatch.setattr("app.api.auth.settings.GMAIL_REFRESH_TOKEN", "")

        db = AsyncMock()
        db.execute = AsyncMock(return_value=_ScalarResult(None))
        db.flush = AsyncMock()

        captured = {}

        def _capture_add(user):
            captured["user"] = user

        db.add = _capture_add

        with patch(
            "app.services.notification_service.create_welcome_notification",
            new_callable=AsyncMock,
        ) as mock_welcome:
            res = await register(
                UserCreate(
                    email="Founder@AcmeAI.com",
                    password="password123",
                    name="Founder",
                ),
                db,
            )

        user = captured["user"]
        assert user.email == "founder@acmeai.com"
        assert user.is_business_account in (None, False)
        assert user.business_domain in (None, "")
        assert user.business_verification_token in (None, "")
        assert user.business_verification_expires is None
        assert res["user"]["is_business_account"] is False
        mock_welcome.assert_awaited_once()

    @pytest.mark.asyncio
    async def test_register_returns_503_when_verification_email_fails(self, monkeypatch):
        from app.api.auth import register
        from app.schemas.auth import UserCreate

        monkeypatch.setattr("app.api.auth.settings.EMAIL_VERIFICATION_ENABLED", True)
        monkeypatch.setattr("app.api.auth.settings.SMTP_HOST", "smtp.example.com")
        monkeypatch.setattr("app.api.auth.settings.GMAIL_REFRESH_TOKEN", "")

        db = AsyncMock()
        db.execute = AsyncMock(return_value=_ScalarResult(None))
        db.flush = AsyncMock()
        db.add = lambda *_args, **_kwargs: None

        with patch(
            "app.services.email_service.send_verification_email",
            new_callable=AsyncMock,
            side_effect=TimeoutError("timed out"),
        ):
            with pytest.raises(HTTPException) as exc:
                await register(
                    UserCreate(
                        email="user@example.com",
                        password="password123",
                        name="User",
                    ),
                    db,
                )

        assert exc.value.status_code == 503
        assert "Email delivery is currently unavailable" in str(exc.value.detail)

    @pytest.mark.asyncio
    async def test_verify_email_retries_for_recently_committed_token(self, monkeypatch):
        from app.api.auth import verify_email

        user = _make_user()
        user.email_verified = False
        user.email_verification_token = "verify-token-123"
        user.email_verification_expires = None

        db = AsyncMock()
        db.execute = AsyncMock(
            side_effect=[_ScalarResult(None), _ScalarResult(None), _ScalarResult(user)]
        )
        db.flush = AsyncMock()

        monkeypatch.setattr("app.api.auth.settings.GMAIL_REFRESH_TOKEN", "")
        monkeypatch.setattr("app.api.auth.settings.SMTP_HOST", "")

        result = await verify_email(token="verify-token-123", db=db)

        assert result["message"] == "Email verified successfully"
        assert result["email_verified"] is True
        assert result["already_verified"] is False
        assert db.execute.await_count == 3

    @pytest.mark.asyncio
    async def test_verify_email_accepts_token_with_surrounding_spaces(self, monkeypatch):
        from app.api.auth import verify_email

        user = _make_user()
        user.email_verified = False
        user.email_verification_token = "trimmed-token"
        user.email_verification_expires = None

        db = AsyncMock()
        db.execute = AsyncMock(return_value=_ScalarResult(user))
        db.flush = AsyncMock()

        monkeypatch.setattr("app.api.auth.settings.GMAIL_REFRESH_TOKEN", "")
        monkeypatch.setattr("app.api.auth.settings.SMTP_HOST", "")

        result = await verify_email(token="  trimmed-token  ", db=db)

        assert result["message"] == "Email verified successfully"
        assert result["email_verified"] is True
        assert result["already_verified"] is False

    @pytest.mark.asyncio
    async def test_verify_email_is_idempotent_and_keeps_token(self, monkeypatch):
        from app.api.auth import verify_email

        user = _make_user()
        user.email_verified = False
        user.email_verification_token = "scanner-safe-token"
        user.email_verification_expires = None

        db = AsyncMock()
        db.execute = AsyncMock(return_value=_ScalarResult(user))
        db.flush = AsyncMock()

        monkeypatch.setattr("app.api.auth.settings.GMAIL_REFRESH_TOKEN", "")
        monkeypatch.setattr("app.api.auth.settings.SMTP_HOST", "")

        first = await verify_email(token="scanner-safe-token", db=db)
        second = await verify_email(token="scanner-safe-token", db=db)

        assert first["message"] == "Email verified successfully"
        assert first["email_verified"] is True
        assert first["already_verified"] is False
        assert "access_token" not in first
        assert user.email_verification_token == "scanner-safe-token"

        assert second["message"] == "Email already verified"
        assert second["email_verified"] is True
        assert second["already_verified"] is True
        assert "access_token" not in second


class TestAdminDeleteUser:
    @pytest.mark.asyncio
    async def test_non_admin_cannot_delete_user(self):
        from app.api import admin as admin_api

        non_admin = _make_user()
        non_admin.is_admin = False

        db = AsyncMock()

        with pytest.raises(HTTPException) as exc:
            await admin_api.admin_delete_user(
                user_id=str(uuid.uuid4()),
                current_user=non_admin,
                db=db,
            )

        assert exc.value.status_code == 403

    @pytest.mark.asyncio
    async def test_admin_cannot_delete_self(self):
        from app.api import admin as admin_api

        admin_user = _make_user(user_id=uuid.uuid4())
        admin_user.is_admin = True

        db = AsyncMock()

        with pytest.raises(HTTPException) as exc:
            await admin_api.admin_delete_user(
                user_id=str(admin_user.id),
                current_user=admin_user,
                db=db,
            )

        assert exc.value.status_code == 400

    @pytest.mark.asyncio
    async def test_admin_delete_user_calls_account_service(self):
        from app.api import admin as admin_api

        admin_user = _make_user(user_id=uuid.uuid4())
        admin_user.is_admin = True

        target_user = _make_user(user_id=uuid.uuid4())

        db = AsyncMock()
        db.execute = AsyncMock(return_value=_ScalarResult(target_user))

        with patch(
            "app.services.account_service.delete_user_account", new_callable=AsyncMock
        ) as mock_delete:
            result = await admin_api.admin_delete_user(
                user_id=str(target_user.id),
                current_user=admin_user,
                db=db,
            )

        assert result["status"] == "ok"
        assert result["deleted_user_id"] == str(target_user.id)
        mock_delete.assert_awaited_once_with(target_user.id, db)


class TestAdminCreditAdjustments:
    @pytest.mark.asyncio
    async def test_non_admin_cannot_adjust_credits(self):
        from app.api import admin as admin_api

        non_admin = _make_user()
        non_admin.is_admin = False

        target_user = _make_user(user_id=uuid.uuid4())
        target_user.credits_balance = 25

        db = AsyncMock()
        db.execute = AsyncMock(return_value=_ScalarResult(target_user))

        with pytest.raises(HTTPException) as exc:
            await admin_api.admin_adjust_user_credits(
                user_id=str(target_user.id),
                body={"operation": "add", "amount": 10, "reason": "support"},
                current_user=non_admin,
                db=db,
            )

        assert exc.value.status_code == 403

    @pytest.mark.asyncio
    async def test_adjust_credits_requires_reason(self):
        from app.api import admin as admin_api

        admin_user = _make_user(user_id=uuid.uuid4())
        admin_user.is_admin = True

        target_user = _make_user(user_id=uuid.uuid4())
        target_user.credits_balance = 25

        db = AsyncMock()
        db.execute = AsyncMock(return_value=_ScalarResult(target_user))

        with pytest.raises(HTTPException) as exc:
            await admin_api.admin_adjust_user_credits(
                user_id=str(target_user.id),
                body={"operation": "add", "amount": 10, "reason": "   "},
                current_user=admin_user,
                db=db,
            )

        assert exc.value.status_code == 400
        assert "Reason is required" in str(exc.value.detail)

    @pytest.mark.asyncio
    async def test_add_credits_creates_audit_and_notification(self):
        from app.api import admin as admin_api

        admin_user = _make_user(user_id=uuid.uuid4())
        admin_user.is_admin = True
        admin_user.name = "Admin One"

        target_user = _make_user(user_id=uuid.uuid4())
        target_user.credits_balance = 25
        target_user.locale = "en"

        added = []

        db = AsyncMock()
        db.execute = AsyncMock(return_value=_ScalarResult(target_user))
        db.flush = AsyncMock()
        db.add = lambda obj: added.append(obj)

        result = await admin_api.admin_adjust_user_credits(
            user_id=str(target_user.id),
            body={"operation": "add", "amount": 10, "reason": "manual support credit"},
            current_user=admin_user,
            db=db,
        )

        assert result["status"] == "ok"
        assert result["user_id"] == str(target_user.id)
        assert result["operation"] == "add"
        assert result["balance_before"] == 25
        assert result["balance_after"] == 35
        assert result["delta"] == 10
        assert target_user.credits_balance == 35

        added_names = {obj.__class__.__name__ for obj in added}
        assert "CreditAdjustment" in added_names
        assert "Notification" in added_names

    @pytest.mark.asyncio
    async def test_adjust_credits_rejects_negative_balance(self):
        from app.api import admin as admin_api

        admin_user = _make_user(user_id=uuid.uuid4())
        admin_user.is_admin = True

        target_user = _make_user(user_id=uuid.uuid4())
        target_user.credits_balance = 8

        db = AsyncMock()
        db.execute = AsyncMock(return_value=_ScalarResult(target_user))

        with pytest.raises(HTTPException) as exc:
            await admin_api.admin_adjust_user_credits(
                user_id=str(target_user.id),
                body={"operation": "adjust", "amount": -10, "reason": "penalty"},
                current_user=admin_user,
                db=db,
            )

        assert exc.value.status_code == 400
        assert "cannot be negative" in str(exc.value.detail)

    @pytest.mark.asyncio
    async def test_set_credits_updates_balance(self):
        from app.api import admin as admin_api

        admin_user = _make_user(user_id=uuid.uuid4())
        admin_user.is_admin = True

        target_user = _make_user(user_id=uuid.uuid4())
        target_user.credits_balance = 42
        target_user.locale = "vi"

        db = AsyncMock()
        db.execute = AsyncMock(return_value=_ScalarResult(target_user))
        db.flush = AsyncMock()
        db.add = lambda *_args, **_kwargs: None

        result = await admin_api.admin_adjust_user_credits(
            user_id=str(target_user.id),
            body={"operation": "set", "target_balance": 7, "reason": "account correction"},
            current_user=admin_user,
            db=db,
        )

        assert result["operation"] == "set"
        assert result["balance_before"] == 42
        assert result["balance_after"] == 7
        assert result["delta"] == -35
        assert target_user.credits_balance == 7
