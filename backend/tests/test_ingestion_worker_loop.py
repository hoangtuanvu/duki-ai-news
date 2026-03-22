"""Tests for Celery worker event-loop lifecycle safety."""

from unittest.mock import MagicMock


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
