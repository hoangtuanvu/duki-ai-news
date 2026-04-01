import json

import pytest

from app.services import scrapy_service


class DummySpider:
    pass


@pytest.mark.asyncio
async def test_run_spider_uses_subprocess_execution(monkeypatch):
    calls = {"count": 0}

    async def _fake_create_subprocess_exec(*cmd, **_kwargs):
        calls["count"] += 1
        assert "--payload" in cmd

        payload_idx = cmd.index("--payload") + 1
        payload_path = cmd[payload_idx]
        with open(payload_path) as payload_file:
            payload = json.load(payload_file)

        with open(payload["output_path"], "w") as out_file:
            json.dump(
                [{"title": "Sample", "url": "https://example.com/article"}],
                out_file,
            )

        class _Proc:
            returncode = 0

            async def communicate(self):
                return b"", b""

        return _Proc()

    # Regression guard: old multiprocessing path fails under daemon workers.
    monkeypatch.setattr(
        scrapy_service.asyncio,
        "create_subprocess_exec",
        _fake_create_subprocess_exec,
    )

    items = await scrapy_service.run_spider(DummySpider, site_url="https://example.com")

    assert calls["count"] == 1
    assert len(items) == 1
    assert items[0]["url"] == "https://example.com/article"
