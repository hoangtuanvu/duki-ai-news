"""RSS/feed ingestion pipeline: Scrapy fetch → normalize → dedup → store."""

import logging
import re
from datetime import datetime, timezone
from hashlib import sha256
from typing import Optional
from uuid import UUID

import httpx
import feedparser
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, text

from app.models.article import Article, ArticleStatus
from app.models.source import Source
from app.services import ai_service
from app.services.scrapy_service import run_spider
from app.spiders.news_spider import NewsFeedSpider
from app.spiders.site_spider import SiteArticlesSpider

logger = logging.getLogger(__name__)

_BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Accept-Encoding": "gzip, deflate, br",
    "Connection": "keep-alive",
    "Upgrade-Insecure-Requests": "1",
    "Sec-Fetch-Site": "none",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Dest": "document",
    "Cache-Control": "no-cache",
}

# Minimal fallback headers — some WAFs reject requests with Sec-Fetch-* headers
_MINIMAL_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (compatible; DukiNewsBot/1.0; +https://dukinews.com/bot)"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
}


# ---------------------------------------------------------------------------
# Feed auto-discovery (lightweight; doesn't need Scrapy)
# ---------------------------------------------------------------------------


async def _discover_feed_url(site_url: str) -> Optional[str]:
    """Auto-discover RSS/Atom feed URL from a site's HTML <link> tags."""
    html = None
    try:
        async with httpx.AsyncClient(
            timeout=15.0, headers=_BROWSER_HEADERS, follow_redirects=True
        ) as client:
            resp = await client.get(site_url)
            if resp.is_error:
                logger.warning(
                    "Feed discovery got HTTP %d for %s", resp.status_code, site_url
                )
                # Retry with minimal headers — some sites reject Sec-Fetch-* / Accept-Encoding
                if resp.status_code in (400, 403):
                    try:
                        resp2 = await client.get(site_url, headers=_MINIMAL_HEADERS)
                        if not resp2.is_error:
                            html = resp2.text if resp2.text else None
                    except Exception:
                        pass
            else:
                html = resp.text if resp.text else None
    except Exception as e:
        logger.warning("Feed discovery fetch failed for %s: %s", site_url, e)

    if html:
        feed_types = r"application/(rss|atom)\+xml|text/xml"
        pattern = r'<link[^>]+type=["\'](' + feed_types + r')["\'][^>]*>'
        for match in re.finditer(pattern, html, re.IGNORECASE):
            tag = match.group(0)
            href_match = re.search(r'href=["\']([^"\']+)', tag)
            if href_match:
                from urllib.parse import urljoin

                href = href_match.group(1)
                if href.startswith("/"):
                    href = urljoin(site_url, href)
                return href

        pattern2 = (
            r'<link[^>]+href=["\']([^"\']+)["\'][^>]+type=["\']('
            + feed_types
            + r')["\'][^>]*>'
        )
        for match in re.finditer(pattern2, html, re.IGNORECASE):
            from urllib.parse import urljoin

            href = match.group(1)
            if href.startswith("/"):
                href = urljoin(site_url, href)
            return href

    # Common feed URL patterns as fallback
    from urllib.parse import urljoin, urlparse

    base_paths = [
        "/feed",
        "/rss",
        "/feed.xml",
        "/rss.xml",
        "/atom.xml",
        "/index.xml",
        "/feeds/posts/default",
        "/blog/rss.xml",
        "/blog/feed",
        "/blog/rss",
        "/blog/atom.xml",
        "/news/rss.xml",
        "/news/feed",
        "/news/rss",
    ]
    parsed = urlparse(site_url)
    source_segments = [s for s in parsed.path.rstrip("/").split("/") if s]
    extra_paths: set[str] = set()
    for seg in source_segments[:2]:
        for suffix in ["rss.xml", "feed", "rss", "atom.xml", "feed.xml"]:
            extra_paths.add(f"/{seg}/{suffix}")
    common_paths = list(dict.fromkeys(base_paths + sorted(extra_paths)))

    for path in common_paths:
        test_url = urljoin(site_url, path)
        try:
            async with httpx.AsyncClient(
                timeout=10.0, headers=_BROWSER_HEADERS
            ) as client:
                resp = await client.get(test_url, follow_redirects=True)
                if resp.status_code == 200:
                    content_type = resp.headers.get("content-type", "")
                    if any(t in content_type for t in ("xml", "rss", "atom")):
                        feed = feedparser.parse(resp.text)
                        if feed.entries:
                            return test_url
        except Exception:
            continue

    return None


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _normalize_url(url: str) -> str:
    """Normalize URL for dedup — strip tracking params, trailing slashes."""
    from urllib.parse import urlparse, urlunparse, parse_qs, urlencode

    parsed = urlparse(url)
    tracking_params = {
        "utm_source",
        "utm_medium",
        "utm_campaign",
        "utm_term",
        "utm_content",
        "ref",
        "fbclid",
        "gclid",
    }
    params = {
        k: v for k, v in parse_qs(parsed.query).items() if k not in tracking_params
    }
    cleaned = parsed._replace(
        query=urlencode(params, doseq=True),
        fragment="",
        path=parsed.path.rstrip("/"),
    )
    return urlunparse(cleaned)


def _same_site_url(a: str | None, b: str | None) -> bool:
    """Treat site root URLs as equal even if one has a trailing slash."""
    if not a or not b:
        return False
    return a.rstrip("/") == b.rstrip("/")


def _extract_og_image(html: str) -> Optional[str]:
    """Extract Open Graph image from HTML."""
    patterns = [
        r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\'>]+)',
        r'<meta[^>]+content=["\']([^"\'>]+)["\'][^>]+property=["\']og:image["\']',
        r'<meta[^>]+name=["\']twitter:image["\'][^>]+content=["\']([^"\'>]+)',
    ]
    for pattern in patterns:
        match = re.search(pattern, html, re.IGNORECASE)
        if match:
            return match.group(1)
    return None


def _estimate_reading_time(text: str) -> int:
    words = len(text.split())
    return max(1, round(words / 238))


async def _url_exists(canonical_url: str, db: AsyncSession) -> bool:
    result = await db.execute(
        select(Article.id).where(Article.canonical_url == canonical_url)
    )
    return result.scalar_one_or_none() is not None


async def _hash_exists(content_hash: str, db: AsyncSession) -> bool:
    result = await db.execute(
        select(Article.id).where(Article.content_hash == content_hash)
    )
    return result.scalar_one_or_none() is not None


async def _semantic_duplicate(
    embedding: list[float], db: AsyncSession, threshold: float = 0.97
) -> bool:
    if not embedding:
        return False
    try:
        max_distance = 1.0 - threshold
        result = await db.execute(
            text(
                "SELECT id FROM articles WHERE embedding IS NOT NULL "
                "AND (embedding <=> :emb) < :max_dist LIMIT 1"
            ),
            {"emb": str(embedding), "max_dist": max_distance},
        )
        return result.scalar_one_or_none() is not None
    except Exception as e:
        logger.warning("Semantic dedup check failed: %s", e)
        return False


async def _acquire_source_ingest_lock(source_id: UUID, db: AsyncSession) -> bool:
    """Acquire a transaction-scoped advisory lock for a source ingestion run.

    Returns False when another process/session is already ingesting the same source.
    """
    try:
        result = await db.execute(
            text("SELECT pg_try_advisory_xact_lock(hashtext(:ns), hashtext(:sid))"),
            {"ns": "duki_ingest_source", "sid": str(source_id)},
        )
        return bool(result.scalar())
    except Exception as e:
        # Keep ingestion functional even if advisory lock acquisition fails unexpectedly.
        logger.warning("Failed to acquire source ingest advisory lock: %s", e)
        return True


def _backoff_wait_hours(error_count: int) -> float:
    """Return minimum wait hours before next attempt for a source."""
    if error_count >= 20:
        return 12.0
    if error_count >= 10:
        return 4.0
    if error_count >= 5:
        return 1.0
    return 0.0


def source_is_in_backoff(
    source: Source,
    *,
    now: datetime | None = None,
) -> tuple[bool, float, float]:
    """Check whether a source should be skipped due to exponential backoff.

    Returns a tuple of: (is_backed_off, age_hours_since_last_fetch, min_wait_hours).
    """
    error_count = source.error_count or 0
    if error_count < 5 or not source.last_fetched_at:
        return False, 0.0, 0.0

    check_now = now or datetime.now(timezone.utc)
    age_hours = (check_now - source.last_fetched_at).total_seconds() / 3600
    min_wait_hours = _backoff_wait_hours(error_count)
    return age_hours < min_wait_hours, age_hours, min_wait_hours


# ---------------------------------------------------------------------------
# Main ingestion pipeline (Scrapy-based)
# ---------------------------------------------------------------------------


async def ingest_source(
    source: Source,
    db: AsyncSession,
    *,
    latest_only: bool = False,
) -> list[Article]:
    """Full ingestion pipeline for one source using Scrapy spiders.

    When *latest_only* is True (used by the scheduler), only articles
    published after the source's ``last_fetched_at`` are processed.

    Sources with high error counts are backed off exponentially to avoid
    hammering rate-limited or broken endpoints.
    """
    # Exponential backoff: skip sources that keep failing.
    # Thresholds (error_count → minimum hours between attempts):
    #   5-9 errors  → wait at least 1 h
    #   10-19 errors → wait at least 4 h
    #   20+ errors  → wait at least 12 h
    is_backed_off, age_hours, min_wait_hours = source_is_in_backoff(source)
    if is_backed_off:
        logger.info(
            "Skipping source %s (error_count=%d, last_fetched %.1fh ago, backoff=%.0fh)",
            source.id,
            source.error_count or 0,
            age_hours,
            min_wait_hours,
        )
        return []

    locked = await _acquire_source_ingest_lock(source.id, db)
    if not locked:
        logger.info(
            "Skipping source %s because another ingestion transaction is in progress",
            source.id,
        )
        return []

    since_ts: str | None = None
    if latest_only and source.last_fetched_at:
        since_ts = source.last_fetched_at.isoformat()

    items: list[dict] = []

    # 1. Try RSS/Atom feed via Scrapy NewsFeedSpider
    if source.feed_url:
        items = await run_spider(
            NewsFeedSpider,
            feed_url=source.feed_url,
            since_timestamp=since_ts,
        )

    # 2. If no items and feed_url points to site root, try auto-discovery
    if not items and _same_site_url(source.feed_url, source.url):
        logger.info("No feed entries from %s, trying auto-discovery", source.feed_url)
        discovered = await _discover_feed_url(source.url)
        if discovered:
            logger.info("Discovered feed URL: %s", discovered)
            source.feed_url = discovered
            items = await run_spider(
                NewsFeedSpider,
                feed_url=discovered,
                since_timestamp=since_ts,
            )

    # 3. Fallback: scrape article links from the site HTML
    if not items:
        logger.info("No feed entries, trying HTML scraping for %s", source.url)
        items = await run_spider(
            SiteArticlesSpider,
            site_url=source.url,
        )

    # 4. Process items — dedup, embed, store
    articles: list[Article] = []

    for item in items:
        url = item.get("url")
        if not url:
            continue

        canonical = _normalize_url(url)

        # URL dedup
        if await _url_exists(canonical, db):
            continue

        # plaintext: prefer spider-extracted, fall back to summary/title
        plaintext = item.get("plaintext") or ""
        if not plaintext:
            raw_fallback = item.get("summary") or item.get("title") or ""
            plaintext = re.sub(r"<[^>]+>", " ", raw_fallback)
            plaintext = re.sub(r"\s+", " ", plaintext).strip()
            if not plaintext:
                logger.debug("Skipping %s — no content available", canonical)
                continue
            logger.debug("Using feed fallback text for %s", canonical)

        # Thumbnail: prefer spider item, fall back to OG image in HTML
        thumbnail = item.get("thumbnail")
        if not thumbnail and item.get("html"):
            thumbnail = _extract_og_image(item["html"])

        reading_time = _estimate_reading_time(plaintext)

        # Content hash dedup
        content_hash = sha256(plaintext.encode()).hexdigest()
        if await _hash_exists(content_hash, db):
            continue

        # Embedding + semantic dedup
        embedding = await ai_service.embed(plaintext[:8000])
        if embedding and await _semantic_duplicate(embedding, db):
            continue

        # Extractive summary (rule-based, no AI cost)
        sentences = [
            s.strip()
            for s in re.split(r"(?<=[.!?])\s+", plaintext.strip())
            if len(s.strip()) > 30
        ]
        if sentences:
            extractive = " ".join(sentences[:3])
        else:
            extractive = item.get("summary") or ""
            if not extractive and plaintext:
                extractive = (
                    (plaintext[:300].rsplit(" ", 1)[0] + "...")
                    if len(plaintext) > 300
                    else plaintext
                )

        # Topic extraction (rule-based)
        from app.services import personalization_service

        topics = personalization_service.extract_topics_rule_based(plaintext)

        # Build metadata
        meta: dict = {}
        if extractive:
            meta["extractive_summary"] = extractive
        if thumbnail:
            meta["thumbnail_url"] = thumbnail
        if reading_time:
            meta["reading_time_minutes"] = reading_time

        # Parse published_at from feed date string (RFC 2822 or ISO 8601)
        published_at = None
        pub_str = item.get("published", "")
        if pub_str:
            try:
                from email.utils import parsedate_to_datetime

                published_at = parsedate_to_datetime(pub_str)
            except Exception:
                try:
                    from datetime import datetime as _dt

                    published_at = _dt.fromisoformat(pub_str)
                except Exception:
                    pass

        article = Article(
            source_id=source.id,
            url=url,
            canonical_url=canonical,
            content_hash=content_hash,
            embedding=embedding,
            title=item.get("title"),
            author=item.get("author"),
            published_at=published_at,
            plaintext=plaintext,
            status=ArticleStatus.READY,
            trust_score=source.health_score,
            metadata_=meta if meta else None,
            topics=topics,
        )
        db.add(article)
        articles.append(article)

    # Update source health metrics
    now = datetime.now(timezone.utc)
    source.last_fetched_at = now
    if articles:
        source.last_success_at = now
        source.error_count = 0
        source.fetch_success_rate = min(
            1.0, (source.fetch_success_rate or 1.0) * 0.9 + 0.1
        )
    else:
        source.error_count = (source.error_count or 0) + 1
        source.fetch_success_rate = max(0.0, (source.fetch_success_rate or 1.0) * 0.9)
        logger.info(
            "Ingestion yielded 0 articles for source %s (url=%s, error_count=%d)",
            source.id,
            source.url,
            source.error_count,
        )

    return articles
