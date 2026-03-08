"""Scrapy spider for scraping article links from HTML pages (no-RSS fallback)."""

import re
from urllib.parse import urljoin, urlparse

import scrapy


class SiteArticlesSpider(scrapy.Spider):
    """Scrape article links from a website's HTML and fetch each article's content.

    Used as a fallback when no RSS/Atom feed is available.

    Spider arguments:
        site_url: The homepage or section URL to scrape links from.
    """

    name = "site_articles"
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

    SKIP_PATH_PARTS = frozenset(
        {
            "tag",
            "tags",
            "category",
            "categories",
            "page",
            "author",
            "login",
            "signup",
            "register",
            "search",
            "about",
            "contact",
            "privacy",
            "terms",
            "sitemap",
            "feed",
            "rss",
            "subscribe",
            "careers",
            "jobs",
        }
    )
    SKIP_EXTENSIONS = re.compile(
        r"\.(css|js|png|jpg|jpeg|gif|svg|pdf|zip|ico|webp|mp4|mp3)$", re.I
    )
    GENERIC_LINK_TEXTS = frozenset(
        {
            "learn more",
            "read more",
            "read",
            "continue",
            "view",
            "more",
            "link",
            "featured",
            "next",
            "prev",
            "previous",
        }
    )

    def __init__(self, site_url=None, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.site_url = site_url
        parsed = urlparse(site_url) if site_url else None
        self.base_domain = parsed.netloc if parsed else ""

    async def start(self):
        if self.site_url:
            yield scrapy.Request(self.site_url, callback=self.parse)

    def parse(self, response):
        url_candidates: dict[str, str] = {}

        for a_tag in response.css("a[href]"):
            href = a_tag.attrib.get("href", "")
            full_url = urljoin(self.site_url, href)
            parsed = urlparse(full_url)

            if parsed.scheme not in ("http", "https"):
                continue
            if parsed.netloc and parsed.netloc != self.base_domain:
                continue

            path = parsed.path.rstrip("/")
            path_parts = [p for p in path.split("/") if p]
            if len(path_parts) < 2:
                continue
            if any(part.lower() in self.SKIP_PATH_PARTS for part in path_parts):
                continue
            if self.SKIP_EXTENSIONS.search(path):
                continue

            title = a_tag.css("::text").get("").strip()

            if (
                not title
                or len(title) < 10
                or title.lower().strip() in self.GENERIC_LINK_TEXTS
            ):
                # Look for a nearby heading
                parent = a_tag.xpath("..")
                heading = parent.css("h1::text, h2::text, h3::text, h4::text").get()
                if not heading:
                    grandparent = parent.xpath("..")
                    heading = grandparent.css(
                        "h1::text, h2::text, h3::text, h4::text"
                    ).get()
                if heading:
                    title = heading.strip()

            existing = url_candidates.get(full_url, "")
            if (
                title
                and len(title) >= 10
                and title.lower().strip() not in self.GENERIC_LINK_TEXTS
            ):
                if len(title) > len(existing):
                    url_candidates[full_url] = title

        for url, title in url_candidates.items():
            if not title:
                continue
            yield scrapy.Request(
                url,
                callback=self.parse_article,
                errback=self.handle_error,
                meta={"title": title, "entry_url": url},
                dont_filter=True,
            )

    def parse_article(self, response):
        html = response.text
        plaintext = self._extract_plaintext(html)
        thumbnail = self._extract_og_image(response)

        yield {
            "url": response.meta.get("entry_url", response.url),
            "title": response.meta.get("title", ""),
            "author": "",
            "published": "",
            "summary": "",
            "thumbnail": thumbnail,
            "html": html,
            "plaintext": plaintext,
        }

    def handle_error(self, failure):
        request = failure.request
        yield {
            "url": request.meta.get("entry_url", request.url),
            "title": request.meta.get("title", ""),
            "author": "",
            "published": "",
            "summary": "",
            "thumbnail": None,
            "html": "",
            "plaintext": "",
        }

    @staticmethod
    def _extract_plaintext(html: str) -> str:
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
        og = response.css('meta[property="og:image"]::attr(content)').get()
        if og:
            return og
        return response.css('meta[name="twitter:image"]::attr(content)').get()
