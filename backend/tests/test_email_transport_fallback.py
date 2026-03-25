from app.services import email_service


def test_gmail_invalid_grant_disables_gmail_for_process(monkeypatch):
    monkeypatch.setattr(email_service.settings, "GMAIL_REFRESH_TOKEN", "dummy-token")
    monkeypatch.setattr(email_service.settings, "GOOGLE_CLIENT_ID", "dummy-client-id")
    monkeypatch.setattr(email_service.settings, "GOOGLE_CLIENT_SECRET", "dummy-client-secret")
    monkeypatch.setattr(email_service.settings, "SMTP_HOST", "smtp.example.com")
    monkeypatch.setattr(email_service, "_GMAIL_DISABLED_FOR_PROCESS", False)

    calls = {"gmail": 0, "smtp": 0}

    def _fake_gmail(*args, **kwargs):
        calls["gmail"] += 1
        raise RuntimeError("invalid_grant: Bad Request")

    def _fake_smtp(*args, **kwargs):
        calls["smtp"] += 1

    monkeypatch.setattr(email_service, "_send_via_gmail_api", _fake_gmail)
    monkeypatch.setattr(email_service, "_send_via_smtp", _fake_smtp)

    email_service._send_email("u@example.com", "subject", "<p>x</p>")
    email_service._send_email("u@example.com", "subject", "<p>x</p>")

    assert calls["gmail"] == 1
    assert calls["smtp"] == 2
    assert email_service._GMAIL_DISABLED_FOR_PROCESS is True


def test_smtp_uses_ssl_on_port_465(monkeypatch):
    monkeypatch.setattr(email_service.settings, "SMTP_HOST", "smtp.example.com")
    monkeypatch.setattr(email_service.settings, "SMTP_PORT", 465)
    monkeypatch.setattr(email_service.settings, "SMTP_USER", "user")
    monkeypatch.setattr(email_service.settings, "SMTP_PASSWORD", "pass")

    calls = {"smtp_ssl": 0, "starttls": 0}

    class _FakeSMTPSSL:
        def __init__(self, *_args, **_kwargs):
            calls["smtp_ssl"] += 1

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def ehlo(self):
            return None

        def login(self, *_args, **_kwargs):
            return None

        def send_message(self, *_args, **_kwargs):
            return None

    class _FakeSMTP:
        def __init__(self, *_args, **_kwargs):
            return None

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def ehlo(self):
            return None

        def starttls(self):
            calls["starttls"] += 1

        def login(self, *_args, **_kwargs):
            return None

        def send_message(self, *_args, **_kwargs):
            return None

    monkeypatch.setattr(email_service.smtplib, "SMTP_SSL", _FakeSMTPSSL)
    monkeypatch.setattr(email_service.smtplib, "SMTP", _FakeSMTP)

    email_service._send_via_smtp("u@example.com", "subject", "<p>x</p>")

    assert calls["smtp_ssl"] == 1
    assert calls["starttls"] == 0


def test_smtp_retries_alternate_port_on_timeout(monkeypatch):
    monkeypatch.setattr(email_service.settings, "SMTP_HOST", "smtp.example.com")
    monkeypatch.setattr(email_service.settings, "SMTP_PORT", 587)
    monkeypatch.setattr(email_service.settings, "SMTP_USER", "user")
    monkeypatch.setattr(email_service.settings, "SMTP_PASSWORD", "pass")

    calls = {"smtp": 0, "smtp_ssl": 0}

    class _FakeSMTP:
        def __init__(self, *_args, **_kwargs):
            calls["smtp"] += 1

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def ehlo(self):
            return None

        def starttls(self):
            raise TimeoutError("timed out")

        def login(self, *_args, **_kwargs):
            return None

        def send_message(self, *_args, **_kwargs):
            return None

    class _FakeSMTPSSL:
        def __init__(self, *_args, **_kwargs):
            calls["smtp_ssl"] += 1

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def ehlo(self):
            return None

        def login(self, *_args, **_kwargs):
            return None

        def send_message(self, *_args, **_kwargs):
            return None

    monkeypatch.setattr(email_service.smtplib, "SMTP", _FakeSMTP)
    monkeypatch.setattr(email_service.smtplib, "SMTP_SSL", _FakeSMTPSSL)

    email_service._send_via_smtp("u@example.com", "subject", "<p>x</p>")

    assert calls["smtp"] == 1
    assert calls["smtp_ssl"] == 1


def test_gmail_token_without_oauth_client_uses_smtp(monkeypatch):
    monkeypatch.setattr(email_service.settings, "GMAIL_REFRESH_TOKEN", "token")
    monkeypatch.setattr(email_service.settings, "GOOGLE_CLIENT_ID", "")
    monkeypatch.setattr(email_service.settings, "GOOGLE_CLIENT_SECRET", "")
    monkeypatch.setattr(email_service.settings, "SMTP_HOST", "smtp.example.com")
    monkeypatch.setattr(email_service, "_GMAIL_DISABLED_FOR_PROCESS", False)

    calls = {"gmail": 0, "smtp": 0}

    def _fake_gmail(*_args, **_kwargs):
        calls["gmail"] += 1

    def _fake_smtp(*_args, **_kwargs):
        calls["smtp"] += 1

    monkeypatch.setattr(email_service, "_send_via_gmail_api", _fake_gmail)
    monkeypatch.setattr(email_service, "_send_via_smtp", _fake_smtp)

    email_service._send_email("u@example.com", "subject", "<p>x</p>")

    assert calls["gmail"] == 0
    assert calls["smtp"] == 1


def test_gmail_auth_failure_evicts_service_cache(monkeypatch):
    """Auth failure must clear the cached Gmail service so a new token gets a fresh build."""
    monkeypatch.setattr(email_service.settings, "GMAIL_REFRESH_TOKEN", "dummy-token")
    monkeypatch.setattr(email_service.settings, "GOOGLE_CLIENT_ID", "client-id")
    monkeypatch.setattr(email_service.settings, "GOOGLE_CLIENT_SECRET", "client-secret")
    monkeypatch.setattr(email_service.settings, "SMTP_HOST", "smtp.example.com")
    monkeypatch.setattr(email_service, "_GMAIL_DISABLED_FOR_PROCESS", False)
    # Seed the cache with a dummy entry
    email_service._GMAIL_SERVICE_CACHE["stale"] = object()

    def _fake_gmail(*_args, **_kwargs):
        raise RuntimeError("invalid_grant: token expired")

    def _fake_smtp(*_args, **_kwargs):
        pass

    monkeypatch.setattr(email_service, "_send_via_gmail_api", _fake_gmail)
    monkeypatch.setattr(email_service, "_send_via_smtp", _fake_smtp)

    email_service._send_email("u@example.com", "subject", "<p>x</p>")

    assert email_service._GMAIL_DISABLED_FOR_PROCESS is True
    assert len(email_service._GMAIL_SERVICE_CACHE) == 0, "Cache should be evicted on auth failure"


def test_welcome_email_vi_text_has_full_b_prefix():
    """Regression: Vietnamese feature list must start with 'Bảng tin', not 'ảng tin'."""
    import asyncio
    from unittest.mock import patch, AsyncMock

    captured = {}

    async def _capture(to, subject, html):
        captured["html"] = html

    with patch.object(email_service, "send_email", side_effect=_capture):
        asyncio.run(email_service.send_welcome_email("v@example.com", "Linh", locale="vi"))

    assert captured, "send_welcome_email did not call send_email"
    html = captured["html"]
    assert "Bảng tin ưu tiên" in html, "Vietnamese text must start with 'Bảng tin ưu tiên'"
    assert ">ảng tin" not in html, "Broken 'ảng tin' prefix must be absent"


def test_streak_milestone_days_includes_3_and_365():
    """Regression: _STREAK_MILESTONE_DAYS must contain 3-day and 365-day milestones."""
    from app.services.notification_service import _STREAK_MILESTONE_DAYS

    assert 3 in _STREAK_MILESTONE_DAYS, "3-day milestone must be present"
    assert 365 in _STREAK_MILESTONE_DAYS, "365-day milestone must be present"


def test_streak_email_covers_3_and_365_milestones():
    """Regression: streak email templates must handle 3 and 365 day milestones."""
    import asyncio
    from unittest.mock import patch

    for days in (3, 365):
        captured = {}

        async def _capture(to, subject, html, _days=days):
            captured["subject"] = subject
            captured["html"] = html

        with patch.object(email_service, "send_email", side_effect=_capture):
            asyncio.run(
                email_service.send_streak_milestone_email(
                    "u@example.com", "User", days, 50
                )
            )

        assert captured, f"send_streak_milestone_email({days}) did not call send_email"
        assert str(days) in captured["subject"], f"Subject must mention {days}"
