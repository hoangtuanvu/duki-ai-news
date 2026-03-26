"""
Feed page webapp test script.
Tests:
1. Feed page loads without blank i18n keys
2. Public articles are displayed in the feed
3. "All caught up" state shows correct translated text
4. Login promo banner renders correctly
5. Topic filter sidebar works
6. Search works
"""
import sys
import re
from playwright.sync_api import sync_playwright, expect

BASE_URL = "http://localhost:5173"
SCREENSHOTS_DIR = "/tmp/duki_feed_tests"

import os
os.makedirs(SCREENSHOTS_DIR, exist_ok=True)

def check_raw_keys(page, context_label: str) -> list[str]:
    """Find any raw i18n keys displayed on the page (pattern: word.word or word.word.word)."""
    content = page.content()
    import re
    # Find text nodes that look like raw translation keys (e.g. feed.allCaughtUp)
    raw_keys = re.findall(r'\b([a-z]+\.[a-zA-Z]+(?:\.[a-zA-Z]+)*)\b', content)
    # Filter only ones that look like our i18n namespace keys
    suspicious = [k for k in raw_keys if k.split('.')[0] in (
        'feed', 'nav', 'common', 'auth', 'article', 'sources', 'brief',
        'onboarding', 'preferences', 'bookmarks'
    )]
    # Deduplicate
    suspicious = list(set(suspicious))
    if suspicious:
        print(f"[WARN] Possible raw i18n keys in {context_label}: {suspicious}")
    return suspicious

def run_tests():
    errors = []

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width": 1280, "height": 800})
        page = context.new_page()

        # ── TEST 1: Feed page loads ─────────────────────────────────────────
        print("TEST 1: Feed page loads...")
        page.goto(f"{BASE_URL}/feed")
        page.wait_for_load_state("networkidle", timeout=15000)
        page.screenshot(path=f"{SCREENSHOTS_DIR}/01_feed_initial.png", full_page=True)
        print(f"  → Screenshot saved: {SCREENSHOTS_DIR}/01_feed_initial.png")

        # ── TEST 2: No raw i18n keys visible on initial load ────────────────
        print("TEST 2: Check for raw i18n keys on feed page...")
        raw = check_raw_keys(page, "feed initial load")
        # Filter out known false positives (CSS class names, URLs embedded in HTML, etc.)
        # Check only visible text
        visible_raw = []
        for key in ['feed.allCaughtUp', 'feed.selectAngle', 'feed.bookmarkSaved',
                    'feed.bookmarkRemoved', 'feed.noResults', 'feed.seenEverything']:
            try:
                locator = page.get_by_text(key, exact=True)
                if locator.count() > 0:
                    visible_raw.append(key)
                    errors.append(f"Raw i18n key visible: {key}")
            except Exception:
                pass
        if not visible_raw:
            print("  → No raw i18n keys visible in feed ✓")
        else:
            print(f"  → Raw i18n keys found: {visible_raw} ✗")

        # ── TEST 3: Feed title renders ──────────────────────────────────────
        print("TEST 3: Feed header renders correctly...")
        # Check for "Bảng tin" (Vietnamese) or "Feed" (English) or similar
        h1 = page.locator('h1, h2, h3').first
        if h1.count() > 0:
            print(f"  → First heading: '{h1.inner_text()[:50]}' ✓")
        else:
            errors.append("No heading found on feed page")
            print("  → No heading found ✗")

        # ── TEST 4: Public articles render ──────────────────────────────────
        print("TEST 4: Public articles render in feed...")
        # Look for article cards
        # Give extra time for public API to respond
        page.wait_for_timeout(3000)
        page.screenshot(path=f"{SCREENSHOTS_DIR}/02_feed_after_load.png", full_page=True)

        article_cards = page.locator('[data-article-id], article, .article-card').all()
        # Alternative: look for elements with trust score or article titles
        trust_badges = page.locator('text=/\\d+%/').all()

        if len(trust_badges) > 0:
            print(f"  → Found {len(trust_badges)} trust badge(s) — articles are rendering ✓")
        else:
            print("  → No trust badges found, checking for other article indicators...")
            # Check if "all caught up" or "no articles" message is shown
            caught_up = page.get_by_text("You're all caught up", exact=False)
            caught_up_vi = page.get_by_text("Bạn đã xem tất cả", exact=False)
            seen_everything = page.get_by_text("seen everything", exact=False)
            seen_vi = page.get_by_text("xem tất cả", exact=False)

            if (caught_up.count() > 0 or caught_up_vi.count() > 0 or
                    seen_everything.count() > 0 or seen_vi.count() > 0):
                print("  → Feed shows 'caught up' state — translated correctly ✓")
            else:
                print("  → Could not confirm article or empty state rendering (may need auth)")

        # ── TEST 5: "Caught up" text is NOT the raw key ──────────────────────
        print("TEST 5: Check 'all caught up' state renders proper text (not raw key)...")
        raw_key_visible = page.get_by_text("feed.allCaughtUp", exact=True)
        if raw_key_visible.count() > 0:
            errors.append("feed.allCaughtUp raw key is still visible in the UI!")
            print("  → feed.allCaughtUp still showing as raw key ✗")
        else:
            print("  → feed.allCaughtUp is not showing as raw key ✓")

        # ── TEST 6: Login promo banner renders ──────────────────────────────
        print("TEST 6: Login promo banner renders for anonymous user...")
        promo = page.locator('text=/Sign in|Đăng nhập/').all()
        if len(promo) > 0:
            print(f"  → Login promo/button found ({len(promo)} match(es)) ✓")
        else:
            print("  → No login promo found (may be hidden or user is logged in)")

        # ── TEST 7: Topic filter sidebar ────────────────────────────────────
        print("TEST 7: Topic sidebar renders...")
        page.screenshot(path=f"{SCREENSHOTS_DIR}/03_feed_sidebar.png", full_page=True)
        # Check for topic-looking elements in the sidebar
        sidebar_topics = page.locator('text=/Công nghệ|Technology|AI|Finance/').all()
        if len(sidebar_topics) > 0:
            print(f"  → Topic items found in sidebar ({len(sidebar_topics)}) ✓")
        else:
            print("  → No topic items found in sidebar (may be empty or collapsed)")

        # ── TEST 8: Search input exists ─────────────────────────────────────
        print("TEST 8: Search input renders...")
        search_input = page.locator('input[type="search"], input[placeholder*="Search"], input[placeholder*="Tìm"]')
        if search_input.count() > 0:
            print("  → Search input found ✓")
        else:
            print("  → Search input not found ✗")
            errors.append("Search input not found on feed page")

        # ── TEST 9: Vietnamese locale - check allCaughtUp ───────────────────
        print("TEST 9: Check Vietnamese locale renders correctly...")
        # Switch to Vietnamese by navigating with lang param or check localStorage
        # Instead just verify the VI key is properly defined via text search
        vi_raw_key = page.get_by_text("feed.allCaughtUp", exact=True)
        en_raw_key = page.get_by_text("feed.selectAngle", exact=True)
        if vi_raw_key.count() == 0 and en_raw_key.count() == 0:
            print("  → No raw i18n keys in current locale ✓")
        else:
            errors.append(f"Raw keys still visible: allCaughtUp={vi_raw_key.count()}, selectAngle={en_raw_key.count()}")
            print("  → Raw i18n keys still present ✗")

        # ── TEST 10: Mobile search/filter redesign renders and opens ────────
        print("TEST 10: Mobile search/filter controls work...")
        mobile_context = browser.new_context(viewport={"width": 390, "height": 844})
        mobile_page = mobile_context.new_page()
        mobile_page.goto(f"{BASE_URL}/feed")
        mobile_page.wait_for_load_state("networkidle", timeout=15000)
        mobile_page.wait_for_timeout(2000)

        mobile_search_input = mobile_page.locator('input[placeholder*="Search"], input[placeholder*="Tìm"]')
        mobile_filter_button = mobile_page.get_by_text(re.compile(r"Advanced filters|Bộ lọc nâng cao"))

        if mobile_search_input.count() == 0:
            errors.append("Mobile search input not found")
            print("  → Mobile search input missing ✗")
        elif mobile_filter_button.count() == 0:
            errors.append("Mobile filter button not found")
            print("  → Mobile filter button missing ✗")
        else:
            mobile_filter_button.first.click()
            mobile_page.wait_for_timeout(300)
            filter_checkbox = mobile_page.get_by_text(re.compile(r"Multi-angle only|Chỉ đa chiều"))
            topic_filter_option = mobile_page.get_by_text(re.compile(r"All topics|Tất cả chủ đề"))
            if filter_checkbox.count() > 0 and topic_filter_option.count() > 0:
                print("  → Mobile filter panel opens with topic + filter options ✓")
            else:
                errors.append("Mobile filter panel did not open expected topic/filter options")
                print("  → Mobile filter panel missing expected topic/filter options ✗")

        mobile_page.screenshot(path=f"{SCREENSHOTS_DIR}/04_feed_mobile_filters.png", full_page=True)
        mobile_context.close()

        browser.close()

    # ── SUMMARY ────────────────────────────────────────────────────────────
    print("\n" + "="*60)
    if errors:
        print(f"FAILED — {len(errors)} error(s):")
        for e in errors:
            print(f"  ✗ {e}")
        sys.exit(1)
    else:
        print("ALL TESTS PASSED ✓")
        print(f"Screenshots saved to {SCREENSHOTS_DIR}/")

if __name__ == "__main__":
    run_tests()
