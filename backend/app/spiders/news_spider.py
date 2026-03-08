"""Scrapy spider for fetching RSS/Atom feeds and scraping article content."""

import logging
import re
from urllib.parse import urljoin

import scrapy
import feedparser

logger = logging.getLogger(__name__)


class NewsFeedSpider(scrapy.Spider):
    """Fetch an RSS/Atom feed and follow each entry to scrape article content.

    Spider arguments:
        feed_url: RSS/Atom feed URL to fetch.
        since_timestamp: ISO-8601 timestamp; skip entries published before this.
    """

    name = "news_feed"
    custom_settings = {
        "ROBOTSTXT_OBEY": False,
        "DOWNLOAD_TIMEOUT": 30,
        "CONCURRENT_REQUESTS": 4,
        "CONCURRENT_REQUESTS_PER_DOMAIN": 2,
        "RETRY_TIMES": 2,
        "RETRY_HTTP_CODES": [429, 500, 502, 503, 504, 522, 524, 408],
        "DOWNLOAD_DELAY": 1.0,
        "RANDOMIZE_DOWNLOAD_DELAY": True,
        "AUTOTHROTTLE_ENABLED": True,
        "AUTOTHROTTLE_START_DELAY": 1.0,
        "AUTOTHROTTLE_MAX_DELAY": 30.0,
        "AUTOTHROTTLE_TARGET_CONCURRENCY": 1.0,
        "LOG_LEVEL": "WARNING",
        "REQUEST_FINGERPRINTER_IMPLEMENTATION": "2.7",
        "USER_AGENT": (
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
            "AppleWebKit/537.36 (KHTML, like Gecko) "
            "Chrome/131.0.0.0 Safari/537.36"
        ),
        "DEFAULT_REQUEST_HEADERS": {
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9",
        },
    }

    def __init__(self, feed_url=None, since_timestamp=None, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.feed_url = feed_url
        self.since_timestamp = since_timestamp

    async def start(self):
        if self.feed_url:
            yield scrapy.Request(self.feed_url, callback=self.parse_feed)

    def parse_feed(self, response):
        feed = feedparser.parse(response.text)
        if not feed.entries:
            self.logger.info("No entries in feed %s", self.feed_url)
            return

        for entry in feed.entries:
            url = entry.get("link", "")
            if not url:
                continue

            # Filter by published date if since_timestamp is set
            if self.since_timestamp and entry.get("published_parsed"):
                import time
                from datetime import datetime, timezone

                try:
                    entry_ts = datetime(
                        *entry.published_parsed[:6], tzinfo=timezone.utc
                    )
                    since_dt = datetime.fromisoformat(self.since_timestamp)
                    if entry_ts <= since_dt:
                        continue
                except (TypeError, ValueError):
                    pass  # Can't parse date; include the entry anyway

            thumbnail = self._extract_thumbnail(entry)

            meta = {
                "entry_url": url,
                "title": entry.get("title", ""),
                "author": entry.get("author", ""),
                "published": entry.get("published", ""),
                "summary": entry.get("summary", ""),
                "thumbnail": thumbnail,
            }

            yield scrapy.Request(
                url,
                callback=self.parse_article,
                errback=self.handle_error,
                meta=meta,
                dont_filter=True,
            )

    def parse_article(self, response):
        html = response.text
        plaintext = self._extract_plaintext(html)

        # Extract thumbnail: prefer feed entry thumbnail, then OG/twitter image
        thumbnail = response.meta.get("thumbnail")
        if not thumbnail:
            thumbnail = self._extract_og_image(response)

        yield {
            "url": response.meta.get("entry_url", response.url),
            "title": response.meta.get("title", ""),
            "author": response.meta.get("author", ""),
            "published": response.meta.get("published", ""),
            "summary": response.meta.get("summary", ""),
            "thumbnail": thumbnail,
            "html": html,
            "plaintext": plaintext,
        }

    def handle_error(self, failure):
        """Yield item with feed-only data when article fetch fails."""
        request = failure.request
        yield {
            "url": request.meta.get("entry_url", request.url),
            "title": request.meta.get("title", ""),
            "author": request.meta.get("author", ""),
            "published": request.meta.get("published", ""),
            "summary": request.meta.get("summary", ""),
            "thumbnail": request.meta.get("thumbnail"),
            "html": "",
            "plaintext": "",
        }

    @staticmethod
    def _extract_thumbnail(entry):
        """Extract thumbnail URL from a feedparser entry."""
        if hasattr(entry, "media_thumbnail") and entry.media_thumbnail:
            return entry.media_thumbnail[0].get("url")
        if hasattr(entry, "media_content") and entry.media_content:
            for mc in entry.media_content:
                if mc.get("medium") == "image" or mc.get("type", "").startswith(
                    "image"
                ):
                    return mc.get("url")
        if hasattr(entry, "links"):
            for link in entry.links:
                if link.get("type", "").startswith("image"):
                    return link.get("href")
        if hasattr(entry, "enclosures"):
            for enc in entry.enclosures:
                if enc.get("type", "").startswith("image"):
                    return enc.get("href") or enc.get("url")
        return None

    @staticmethod
    def _extract_plaintext(html: str) -> str:
        """Extract plaintext from HTML using trafilatura with fallback."""
        try:
            import trafilatura

            return (
                trafilatura.extract(html, include_comments=False, include_tables=False)
                or ""
            )
        except Exception:
            text = re.sub(r"<[^>]+>", " ", html)
            return re.sub(r"\s+", " ", text).strip()

    @staticmethod
    def _extract_og_image(response) -> str | None:
        """Extract Open Graph or Twitter Card image from response."""
        og = response.css('meta[property="og:image"]::attr(content)').get()
        if og:
            return og
        tw = response.css('meta[name="twitter:image"]::attr(content)').get()
        return tw
