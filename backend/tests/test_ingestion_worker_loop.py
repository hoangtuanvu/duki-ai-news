"""Tests for Celery worker event-loop lifecycle safety."""

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4
from unittest.mock import MagicMock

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
