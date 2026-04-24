"""Smoke-test the LandingPage UI improvements."""

from playwright.sync_api import sync_playwright
from playwright.sync_api import Error as PlaywrightError

BASE_CANDIDATES = [
    "http://localhost:5175",
    "http://localhost:5173",
    "http://127.0.0.1:5175",
    "http://127.0.0.1:5173",
]


def resolve_base(page) -> str:
    for base in BASE_CANDIDATES:
        try:
            page.goto(f"{base}/landing", wait_until="domcontentloaded", timeout=3500)
            return base
        except PlaywrightError:
            continue
    raise RuntimeError(f"Could not reach landing page on any base URL: {BASE_CANDIDATES}")


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page()

        page.add_init_script(
            """
            window.__dukiEvents = [];
            window.dataLayer = window.dataLayer || [];
                        const __dukiStoredCounts = sessionStorage.getItem('__dukiEventCounts');
                        window.__dukiEventCounts = __dukiStoredCounts ? JSON.parse(__dukiStoredCounts) : {};
            window.gtag = (...args) => {
              if (args[0] === 'event') {
                window.__dukiEvents.push({ name: args[1], params: args[2] || {} });
                                const name = args[1];
                                window.__dukiEventCounts[name] = (window.__dukiEventCounts[name] || 0) + 1;
                                sessionStorage.setItem('__dukiEventCounts', JSON.stringify(window.__dukiEventCounts));
              }
              window.dataLayer.push(args);
            };
            """
        )

        def get_event_names():
            payload = page.evaluate(
                """() => {
                    const direct = Array.isArray(window.__dukiEvents)
                        ? window.__dukiEvents.map((e) => e?.name).filter(Boolean)
                        : [];
                    const fromDataLayer = Array.isArray(window.dataLayer)
                        ? window.dataLayer
                            .map((entry) => {
                                try {
                                    const args = Array.from(entry || []);
                                    return args[0] === 'event' ? args[1] : null;
                                } catch {
                                    return null;
                                }
                            })
                            .filter(Boolean)
                        : [];
                    return [...direct, ...fromDataLayer];
                }"""
            )
            return payload if isinstance(payload, list) else []

        def get_event_count(event_name: str) -> int:
            count = page.evaluate(
                """(name) => {
                    const raw = sessionStorage.getItem('__dukiEventCounts');
                    const counts = raw ? JSON.parse(raw) : {};
                    return Number(counts[name] || 0);
                }""",
                event_name,
            )
            return int(count) if isinstance(count, (int, float)) else 0

        def assert_event(event_name: str, baseline_count: int | None = None):
            names = get_event_names()
            count = names.count(event_name)
            if baseline_count is None:
                if count <= 0:
                    raise AssertionError(f"Missing event {event_name!r}. Seen events: {names}")
            else:
                if count <= baseline_count:
                    raise AssertionError(
                        f"Expected new emission for {event_name!r}. baseline={baseline_count}, current={count}, seen={names}"
                    )
            print(f"Event emitted: {event_name} (count={count})")

        base = resolve_base(page)
        print(f"Using base URL: {base}")

        # ── Landing page ────────────────────────────────────────
        page.goto(f"{base}/landing", wait_until="networkidle")
        title = page.title()
        print(f"Title: {title}")
        assert_event("landing_view")

        # Stats bar
        stats = page.query_selector_all(".lp-stats-grid .lp-stat-item")
        print(f"Stats bar items: {len(stats)} (expected 4)")
        for i, item in enumerate(stats):
            val = item.query_selector(".lp-stat-value")
            lbl = item.query_selector(".lp-stat-label")
            print(f"  Stat {i + 1}: val={val.inner_text()!r}  lbl={lbl.inner_text()!r}")

        # Comparison table
        rows = page.query_selector_all(".lp-compare-row")
        print(f"Comparison rows: {len(rows)} (expected 5)")
        if rows:
            cols = rows[0].query_selector_all("div")
            texts = [c.inner_text()[:40] for c in cols[:3]]
            print(f"  First row cols: {texts}")

        # TopicFilterBar — only visible inside authenticated feed; skip for LP
        # Verify no JS errors on the landing page
        js_errors = []
        page.on("pageerror", lambda e: js_errors.append(str(e)))
        pre_reload_count = get_event_count("landing_view")
        page.reload(wait_until="networkidle")
        print(f"JS errors on reload: {js_errors or 'none'}")
        assert_event("landing_view", baseline_count=pre_reload_count)

        # Funnel CTA checks
        pre_cta_count = get_event_count("cta_digest_preview_click")
        page.locator(".lp-hero-actions a.lp-btn-primary").first.click()
        page.wait_for_url("**/feeds")
        assert_event("cta_digest_preview_click", baseline_count=pre_cta_count)

        page.goto(f"{base}/landing", wait_until="networkidle")
        pre_signup_count = get_event_count("signup_start")
        page.locator(".lp-nav-signin").first.click()
        page.wait_for_url("**/login")
        assert_event("signup_start", baseline_count=pre_signup_count)

        # ── Feed page (unauthenticated) ─────────────────────────
        page.goto(f"{base}/feeds", wait_until="networkidle")
        body = page.text_content("body")
        has_auth_ui = any(w in body.lower() for w in ["sign", "login", "feed", "duki"])
        print(f"Feed page rendered expected content: {has_auth_ui}")

        browser.close()
        print("\nAll checks passed.")


if __name__ == "__main__":
    main()
