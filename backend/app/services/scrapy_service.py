"""Service to run Scrapy spiders from async FastAPI code.

Runs spiders in an external Python subprocess to isolate Twisted's reactor
from the worker event loop and remain compatible with daemon worker processes.
"""

import argparse
import asyncio
import importlib
import json
import logging
import os
import sys
import tempfile
from typing import Any

logger = logging.getLogger(__name__)


def _run_spider_in_process(
    spider_module: str,
    spider_class: str,
    output_path: str,
    spider_kwargs: dict[str, Any],
):
    """Run a Scrapy spider in an isolated child process.

    Writes collected items to *output_path* as JSON.
    """
    from scrapy.crawler import CrawlerProcess

    mod = importlib.import_module(spider_module)
    spider_cls = getattr(mod, spider_class)

    settings = {
        "FEEDS": {output_path: {"format": "json", "overwrite": True}},
        "LOG_LEVEL": "WARNING",
        "REQUEST_FINGERPRINTER_IMPLEMENTATION": "2.7",
        "TWISTED_REACTOR": "twisted.internet.asyncioreactor.AsyncioSelectorReactor",
    }

    process = CrawlerProcess(settings=settings)
    process.crawl(spider_cls, **spider_kwargs)
    process.start()


async def run_spider(spider_cls: type, **kwargs: Any) -> list[dict]:
    """Run a Scrapy spider asynchronously and return collected items.

    The spider runs in a separate Python subprocess so Twisted's reactor doesn't
    conflict with the running asyncio event loop.
    """
    fd, output_path = tempfile.mkstemp(suffix=".json", prefix="scrapy_")
    os.close(fd)
    # Pre-write empty array so json.load won't fail on empty file
    with open(output_path, "w") as f:
        f.write("[]")

    try:
        payload_fd, payload_path = tempfile.mkstemp(
            suffix=".json", prefix="scrapy_payload_"
        )
        os.close(payload_fd)
        payload = {
            "spider_module": spider_cls.__module__,
            "spider_class": spider_cls.__name__,
            "output_path": output_path,
            "spider_kwargs": kwargs,
        }
        with open(payload_path, "w") as payload_file:
            json.dump(payload, payload_file)

        proc = await asyncio.create_subprocess_exec(
            sys.executable,
            "-m",
            "app.services.scrapy_service",
            "--payload",
            payload_path,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )

        _stdout, stderr = await proc.communicate()

        try:
            os.unlink(payload_path)
        except OSError:
            pass

        if proc.returncode != 0:
            logger.error(
                "Spider %s subprocess exited with code %d: %s",
                spider_cls.__name__,
                proc.returncode,
                (stderr.decode("utf-8", errors="ignore").strip() if stderr else ""),
            )

        with open(output_path) as f:
            content = f.read().strip()
            if not content:
                return []
            items = json.loads(content)
            return items if isinstance(items, list) else []

    except Exception as e:
        logger.error("Spider execution failed: %s", e)
        return []
    finally:
        try:
            os.unlink(output_path)
        except OSError:
            pass


def _cli_main(argv: list[str] | None = None) -> int:
    """CLI entrypoint used by run_spider() subprocess execution."""
    parser = argparse.ArgumentParser(description="Run Scrapy spider once")
    parser.add_argument("--payload", required=True, help="Path to payload JSON file")
    args = parser.parse_args(argv)

    try:
        with open(args.payload) as f:
            payload = json.load(f)

        _run_spider_in_process(
            spider_module=payload["spider_module"],
            spider_class=payload["spider_class"],
            output_path=payload["output_path"],
            spider_kwargs=payload.get("spider_kwargs", {}),
        )
        return 0
    except Exception as exc:
        logger.error("Spider subprocess execution failed: %s", exc)
        return 1


if __name__ == "__main__":
    raise SystemExit(_cli_main())
