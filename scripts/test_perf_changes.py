"""
Playwright test to validate performance optimization changes:
- React.lazy() code splitting (pages load on navigation)
- Suspense fallback renders without crashing
- Key pages still render correctly after refactor
"""

from playwright.sync_api import sync_playwright
import sys

BASE = "http://localhost:5174"


def run():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page()
        errors = []

        page.on(
            "console",
            lambda msg: (
                errors.append(f"CONSOLE {msg.type}: {msg.text}")
                if msg.type == "error" and "Failed to load resource" not in msg.text
                else None
            ),
        )
        page.on("pageerror", lambda exc: errors.append(f"PAGE ERROR: {exc}"))

        # 1. Landing page (lazy-loaded)
        print("Testing: / → /feeds redirect ...")
        page.goto(BASE + "/", wait_until="networkidle")
        assert "/feeds" in page.url, f"Expected redirect to /feeds, got {page.url}"
        print(f"  ✓ Redirected to {page.url}")

        # 2. Feed page renders with article cards or empty state, no crash
        print("Testing: /feeds renders ...")
        page.goto(BASE + "/feeds", wait_until="networkidle")
        # Check no React Suspense infinite loading state (spinner shouldn't persist)
        page.wait_for_timeout(2000)
        title = page.title()
        print(f"  ✓ Feed page loaded, title: {title}")
        # Check that the page has content (not just the PageLoader spinner)
        body_text = page.inner_text("body")
        assert len(body_text) > 50, (
            "Feed page body too short, possible rendering failure"
        )
        print(f"  ✓ Feed page has content ({len(body_text)} chars)")

        # 3. Landing page (lazy-loaded)
        print("Testing: /landing renders ...")
        page.goto(BASE + "/landing", wait_until="networkidle")
        page.wait_for_timeout(1000)
        body_text = page.inner_text("body")
        assert "Duki" in body_text or "News" in body_text or "AI" in body_text, (
            "Landing page seems empty"
        )
        print(f"  ✓ Landing page loaded ({len(body_text)} chars)")

        # 4. Login page (lazy-loaded)
        print("Testing: /login renders ...")
        page.goto(BASE + "/login", wait_until="networkidle")
        page.wait_for_timeout(1000)
        body_text = page.inner_text("body")
        assert len(body_text) > 30, "Login page seems empty"
        print(f"  ✓ Login page loaded ({len(body_text)} chars)")

        # 5. Privacy page (lazy-loaded)
        print("Testing: /privacy renders ...")
        page.goto(BASE + "/privacy", wait_until="networkidle")
        page.wait_for_timeout(500)
        body_text = page.inner_text("body")
        assert len(body_text) > 30, "Privacy page seems empty"
        print(f"  ✓ Privacy page loaded ({len(body_text)} chars)")

        # 6. Terms page (lazy-loaded)
        print("Testing: /terms renders ...")
        page.goto(BASE + "/terms", wait_until="networkidle")
        page.wait_for_timeout(500)
        body_text = page.inner_text("body")
        assert len(body_text) > 30, "Terms page seems empty"
        print(f"  ✓ Terms page loaded ({len(body_text)} chars)")

        # 7. Trends page (lazy-loaded)
        print("Testing: /trends renders ...")
        page.goto(BASE + "/trends", wait_until="networkidle")
        page.wait_for_timeout(1000)
        body_text = page.inner_text("body")
        assert len(body_text) > 30, "Trends page seems empty"
        print(f"  ✓ Trends page loaded ({len(body_text)} chars)")

        browser.close()

        if errors:
            print("\nConsole/page errors detected:")
            for e in errors:
                print(f"  {e}")
            sys.exit(1)
        else:
            print("\n✓ All pages rendered correctly after performance refactor.")


if __name__ == "__main__":
    run()
