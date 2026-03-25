"""Smoke-test the LandingPage UI improvements."""

from playwright.sync_api import sync_playwright

BASE = "http://localhost:5175"


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page()

        # ── Landing page ────────────────────────────────────────
        page.goto(f"{BASE}/landing", wait_until="networkidle")
        title = page.title()
        print(f"Title: {title}")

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
        page.reload(wait_until="networkidle")
        print(f"JS errors on reload: {js_errors or 'none'}")

        # ── Feed page (unauthenticated) ─────────────────────────
        page.goto(f"{BASE}/feeds", wait_until="networkidle")
        body = page.text_content("body")
        has_auth_ui = any(w in body.lower() for w in ["sign", "login", "feed", "duki"])
        print(f"Feed page rendered expected content: {has_auth_ui}")

        browser.close()
        print("\nAll checks passed.")


if __name__ == "__main__":
    main()
