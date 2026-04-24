"""Tests for Celery worker event-loop lifecycle safety."""

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4
from unittest.mock import AsyncMock, MagicMock

import pytest


def _reset_worker_loop(worker_module):
    loop = getattr(worker_module, "_TASK_LOOP", None)
    if loop is not None and not loop.is_closed():
        loop.close()
    worker_module._TASK_LOOP = None


def test_run_async_reuses_one_loop_per_process():
    from app.workers import ingestion_worker as worker

    _reset_worker_loop(worker)
    try:
        first = worker._run_async(worker.asyncio.sleep(0, result="ok-1"))
        first_loop = worker._TASK_LOOP
        second = worker._run_async(worker.asyncio.sleep(0, result="ok-2"))
        second_loop = worker._TASK_LOOP

        assert first == "ok-1"
        assert second == "ok-2"
        assert first_loop is second_loop
        assert first_loop is not None
        assert not first_loop.is_closed()
    finally:
        _reset_worker_loop(worker)


def test_worker_process_init_resets_db_pool_and_loop(monkeypatch):
    from app.workers import ingestion_worker as worker

    _reset_worker_loop(worker)

    # Seed an existing loop to confirm replacement.
    old_loop = worker.asyncio.new_event_loop()
    worker._TASK_LOOP = old_loop

    dispose_mock = MagicMock()
    fake_engine = MagicMock()
    fake_engine.sync_engine.dispose = dispose_mock

    monkeypatch.setattr("app.database.engine", fake_engine)

    worker._on_worker_process_init()

    dispose_mock.assert_called_once_with(close=False)
    assert worker._TASK_LOOP is not None
    assert worker._TASK_LOOP is not old_loop
    assert old_loop.is_closed()

    _reset_worker_loop(worker)


@pytest.mark.asyncio
async def test_ingest_all_skips_backoff_sources(monkeypatch):
    from app.workers import ingestion_worker as worker
    from app.models.source import Source

    now = datetime.now(timezone.utc)
    ready = Source(
        id=uuid4(),
        url="https://ready.example",
        feed_url="https://ready.example/feed.xml",
        is_active=True,
        error_count=0,
        last_fetched_at=now - timedelta(minutes=10),
    )
    blocked = Source(
        id=uuid4(),
        url="https://blocked.example",
        feed_url="https://blocked.example/feed.xml",
        is_active=True,
        error_count=20,
        last_fetched_at=now - timedelta(hours=2),
    )
    recovered = Source(
        id=uuid4(),
        url="https://recovered.example",
        feed_url="https://recovered.example/feed.xml",
        is_active=True,
        error_count=20,
        last_fetched_at=now - timedelta(hours=13),
    )

    class _Result:
        def __init__(self, rows):
            self._rows = rows

        def scalars(self):
            return self

        def all(self):
            return self._rows

    class _Session:
        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def execute(self, _stmt):
            return _Result([ready, blocked, recovered])

    monkeypatch.setattr("app.database.AsyncSessionLocal", lambda: _Session())

    queued: list[tuple[str, bool]] = []
    monkeypatch.setattr(
        worker,
        "ingest_source_task",
        SimpleNamespace(
            delay=lambda source_id, latest_only=True: queued.append(
                (source_id, latest_only)
            )
        ),
    )

    await worker._ingest_all()

    queued_ids = {source_id for source_id, _ in queued}
    assert str(ready.id) in queued_ids
    assert str(recovered.id) in queued_ids
    assert str(blocked.id) not in queued_ids


def test_ingest_source_task_retries_on_failure(monkeypatch):
    """ingest_source_task must retry (not fail immediately) when _run_async errors.

    With max_retries=3, Task.apply() runs the task 4 times total (1 initial + 3 retries)
    before storing the failure in the result backend.
    """
    from app.workers import ingestion_worker as worker

    call_count = 0

    def fake_run_async(coro):
        nonlocal call_count
        coro.close()  # avoid ResourceWarning
        call_count += 1
        raise RuntimeError("simulated ingestion failure")

    monkeypatch.setattr(worker, "_run_async", fake_run_async)

    # apply() exhausts max_retries=3, then stores failure (does not re-raise by default)
    result = worker.ingest_source_task.apply(args=[str(uuid4())])

    # 1 initial attempt + 3 retries = 4 total calls
    assert call_count == 4, (
        f"Expected 4 total attempts (1 + max_retries=3), got {call_count}. "
        "self.retry() is likely not being called."
    )
    assert result.failed(), (
        "Task result must be marked as failed after exhausting retries"
    )


@pytest.mark.asyncio
async def test_reengagement_email_skipped_when_dedup_blocks(monkeypatch):
    """_send_reengagement_emails must not send email when create_re_engagement_notification
    returns False (weekly cooldown already triggered)."""
    from datetime import datetime, timedelta, timezone
    from app.workers import ingestion_worker as worker

    emails_sent: list = []
    now_utc = datetime.now(timezone.utc)
    last_active = now_utc - timedelta(days=3)

    class _User:
        id = uuid4()
        email = "inactive@example.com"
        name = "Test"
        locale = "en"
        email_verified = True

    user = _User()

    class _MockSession:
        def __init__(self):
            self._call = 0

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return False

        async def commit(self):
            pass

        async def execute(self, _stmt):
            self._call += 1
            call_no = self._call

            class _R:
                def scalars(self):
                    return self

                def all(inner):
                    if call_no == 1:
                        return [user]  # users list
                    return [("Test Article Title",)]  # article titles

                def scalar_one_or_none(inner):
                    return last_active  # max(seen_at)

                def scalar_one(inner):
                    return 10  # unseen_count

            return _R()

    monkeypatch.setattr("app.database.AsyncSessionLocal", lambda: _MockSession())

    # Patch email sender to track calls
    import app.services.email_service as email_svc

    async def fake_send(*args, **kwargs):
        emails_sent.append(True)

    monkeypatch.setattr(email_svc, "send_reengagement_email", fake_send)

    # Case 1: dedup returns False → no email
    import app.services.notification_service as notif_svc

    async def dedup_notif(user_id, db):
        return False  # already sent this week

    monkeypatch.setattr(notif_svc, "create_re_engagement_notification", dedup_notif)
    await worker._send_reengagement_emails()
    assert len(emails_sent) == 0, "Email must NOT be sent when dedup blocks it"

    # Case 2: dedup returns True → email sent
    async def allow_notif(user_id, db):
        return True

    monkeypatch.setattr(notif_svc, "create_re_engagement_notification", allow_notif)
    await worker._send_reengagement_emails()
    assert len(emails_sent) == 1, "Email must be sent when dedup allows it"


# ---------------------------------------------------------------------------
# Tests for email transport pre-check and daily digest dedup gate
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_send_daily_digest_skips_when_no_transport(monkeypatch):
    """_send_daily_digest must return immediately when no email transport is configured.

    Root cause fix: without this guard, every user would get a per-user error log
    but the transport misconfiguration would be invisible in task logs.
    """
    from app.workers import ingestion_worker as worker
    import app.services.email_service as email_svc

    # Simulate no transport configured
    monkeypatch.setattr(
        email_svc,
        "get_email_transport_diagnostic",
        lambda: {
            "transport_configured": False,
            "active_transport": "none",
            "gmail_token_present": False,
            "gmail_oauth_ready": False,
            "smtp_host_configured": False,
            "gmail_disabled_for_process": False,
            "gmail_client_id_present": False,
            "gmail_client_secret_present": False,
            "smtp_auth_configured": False,
        },
    )

    db_execute_called = []

    class _Session:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return False

        async def execute(self, _stmt):
            db_execute_called.append(True)
            return MagicMock()

    monkeypatch.setattr("app.database.AsyncSessionLocal", lambda: _Session())

    await worker._send_daily_digest()

    # No DB query should have been made — task should bail out immediately
    assert not db_execute_called, (
        "_send_daily_digest must return early when no email transport is configured, "
        "not iterate through users and fail per-user."
    )


@pytest.mark.asyncio
async def test_send_daily_digest_dedup_gate_prevents_duplicate_email(monkeypatch):
    """_send_daily_digest must NOT send email when create_daily_digest returns False.

    Root cause fix: previously, if the in-app notification already existed (dedup),
    the email was still sent — causing duplicates on task restarts.
    """
    from app.workers import ingestion_worker as worker
    import app.services.email_service as email_svc
    import app.services.notification_service as notif_svc

    # Transport is fine
    monkeypatch.setattr(
        email_svc,
        "get_email_transport_diagnostic",
        lambda: {
            "transport_configured": True,
            "active_transport": "smtp",
            "gmail_token_present": False,
            "gmail_oauth_ready": False,
            "smtp_host_configured": True,
            "gmail_disabled_for_process": False,
            "gmail_client_id_present": False,
            "gmail_client_secret_present": False,
            "smtp_auth_configured": True,
        },
    )

    now_utc = datetime.now(timezone.utc)

    class _User:
        id = uuid4()
        email = "user@example.com"
        name = "Test"
        locale = "en"
        email_verified = True

    class _Pref:
        email_digest_enabled = True
        email_digest_hour = now_utc.hour  # matches current hour so digest runs

    user = _User()
    pref = _Pref()
    articles = [
        {
            "id": str(uuid4()),
            "title": "Test",
            "source_name": "S",
            "url": "https://x.com",
            "trust_score": 0.9,
        }
    ]

    class _Session:
        def __init__(self):
            self._call = 0  # per-instance so Case 1 and Case 2 each start fresh

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return False

        async def commit(self):
            pass

        async def rollback(self):
            pass

        async def execute(self, _stmt):
            self._call += 1
            r = MagicMock()
            if self._call == 1:
                # User list query
                r.scalars.return_value.all.return_value = [user]
            elif self._call == 2:
                # Preference query
                r.scalar_one_or_none.return_value = pref
            else:
                r.scalar_one_or_none.return_value = None
            return r

    monkeypatch.setattr("app.database.AsyncSessionLocal", lambda: _Session())

    # Patch get_daily_digest_articles_for_user to return articles
    async def fake_get_articles(user_id, db, limit=10, lookback_hours=24):
        return ("en", articles)

    monkeypatch.setattr(
        notif_svc, "get_daily_digest_articles_for_user", fake_get_articles
    )

    emails_sent: list = []

    async def fake_send_email(*args, **kwargs):
        emails_sent.append(True)

    monkeypatch.setattr(email_svc, "send_news_digest_email", fake_send_email)

    # Case 1: create_daily_digest returns False (already sent today) → no email
    async def notif_dedup(*args, **kwargs):
        return False

    monkeypatch.setattr(notif_svc, "create_daily_digest", notif_dedup)
    await worker._send_daily_digest()
    assert len(emails_sent) == 0, "Email must NOT be sent when dedup returns False"

    # Case 2: create_daily_digest returns True → email sent
    async def notif_ok(*args, **kwargs):
        return True

    monkeypatch.setattr(notif_svc, "create_daily_digest", notif_ok)
    await worker._send_daily_digest()
    assert len(emails_sent) == 1, "Email must be sent when dedup returns True"
