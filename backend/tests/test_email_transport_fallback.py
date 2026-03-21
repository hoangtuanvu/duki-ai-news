from app.services import email_service


def test_gmail_invalid_grant_disables_gmail_for_process(monkeypatch):
    monkeypatch.setattr(email_service.settings, "GMAIL_REFRESH_TOKEN", "dummy-token")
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
