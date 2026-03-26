"""Playwright test to validate the redesigned Trends page."""

from playwright.sync_api import sync_playwright

BASE = "http://localhost:5173"


def test_trends_page():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page()

        print("\n[1] Navigate to Trends page")
        page.goto(f"{BASE}/trends", wait_until="networkidle")
        page.wait_for_timeout(1500)

        print("[2] Check page title / header is present")
        # Page should render – look for "Trends" or "Signal intelligence" text
        body_text = page.inner_text("body")
        assert "trend" in body_text.lower() or "signal" in body_text.lower(), \
            f"Expected trend/signal text in page body. Got (first 500): {body_text[:500]}"
        print("    ✓ Trends page rendered with expected content")

        print("[3] Check nav link is present")
        nav = page.locator("nav")
        assert nav.count() > 0, "Expected navigation element"
        print("    ✓ Nav present")

        print("[4] Take screenshot of Trends page")
        page.screenshot(path="/tmp/trends_redesign.png", full_page=False)
        print("    ✓ Screenshot saved to /tmp/trends_redesign.png")

        print("[5] Check for scoring explainer text (if trends data loaded)")
        # The explainer only shows when trends are loaded
        page.wait_for_timeout(2000)
        page_text = page.inner_text("body").lower()
        # Either we see the explainer or a 'no trends' state
        has_explainer = "signal strength" in page_text or "velocity" in page_text
        has_empty = "no trends" in page_text or "chưa có xu hướng" in page_text
        print(f"    has_explainer={has_explainer}, has_empty={has_empty}")
        # At least one of these states must be true
        assert has_explainer or has_empty, \
            f"Unexpected page state. Text sample: {page_text[:300]}"
        print("    ✓ Trends page in expected state")

        print("[6] Check sidebar renders (desktop viewport)")
        # sidebar has the trends list
        sidebar = page.locator("aside")
        assert sidebar.count() > 0, "Expected aside/sidebar element"
        print("    ✓ Sidebar element present")

        print("[7] Take full-page screenshot")
        page.screenshot(path="/tmp/trends_full.png", full_page=True)
        print("    ✓ Full screenshot saved to /tmp/trends_full.png")

        print("[8] Mobile flow: open trend detail from list")
        mobile = browser.new_context(viewport={"width": 390, "height": 844})
        mpage = mobile.new_page()
        mpage.goto(f"{BASE}/trends", wait_until="networkidle")
        mpage.wait_for_timeout(1200)

        # If no trends are available, this is still a valid app state.
        if mpage.locator("button[role='listitem']").count() > 0:
            first_card = mpage.locator("button[role='listitem']").first
            first_card.click()
            mpage.wait_for_timeout(500)
            body_after_tap = mpage.inner_text("body").lower()
            has_detail_signals = (
                "related articles" in body_after_tap
                or "bài viết liên quan" in body_after_tap
                or "ai summary" in body_after_tap
                or "tóm tắt ai" in body_after_tap
            )
            assert has_detail_signals, "Expected trend detail view after tapping mobile card"
            print("    ✓ Mobile tap opens detail view")
        else:
            print("    ✓ No trends available on mobile (valid empty state)")

        mpage.screenshot(path="/tmp/trends_mobile.png", full_page=True)
        print("    ✓ Mobile screenshot saved to /tmp/trends_mobile.png")
        mobile.close()

        browser.close()
        print("\n✅ All Trends page checks passed!")


if __name__ == "__main__":
    test_trends_page()
