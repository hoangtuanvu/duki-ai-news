"""Service to run Scrapy spiders from async FastAPI code.

Uses multiprocessing to isolate Twisted's reactor from the asyncio event loop.
"""

import asyncio
import importlib
import json
import logging
import multiprocessing
import os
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

    The spider runs in a child process so Twisted's reactor doesn't
    conflict with the running asyncio event loop.
    """
    fd, output_path = tempfile.mkstemp(suffix=".json", prefix="scrapy_")
    os.close(fd)
    # Pre-write empty array so json.load won't fail on empty file
    with open(output_path, "w") as f:
        f.write("[]")

    try:
        ctx = multiprocessing.get_context("spawn")
        proc = ctx.Process(
            target=_run_spider_in_process,
            args=(
                spider_cls.__module__,
                spider_cls.__name__,
                output_path,
                kwargs,
            ),
        )
        proc.start()

        # Wait without blocking the event loop
        while proc.is_alive():
            await asyncio.sleep(0.5)
        proc.join()

        if proc.exitcode != 0:
            logger.error(
                "Spider %s exited with code %d",
                spider_cls.__name__,
                proc.exitcode or -1,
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
