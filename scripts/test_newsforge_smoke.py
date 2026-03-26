"""
NewsForge smoke test (Playwright).
Checks:
1. Page loads on desktop without raw i18n keys for new NewsForge strings.
2. Mobile view does not open the draft-history sheet by default.
3. Mobile history button opens the sheet on demand.
"""

import os
import re
import sys
from playwright.sync_api import sync_playwright

BASE_URL = "http://localhost:5173"
SCREENSHOTS_DIR = "/tmp/duki_newsforge_smoke"
os.makedirs(SCREENSHOTS_DIR, exist_ok=True)


def _fail(errors: list[str]) -> None:
    print("\n" + "=" * 60)
    if errors:
        print(f"FAILED - {len(errors)} issue(s):")
        for err in errors:
            print(f"  - {err}")
        sys.exit(1)
    print("PASSED - NewsForge smoke checks succeeded")


def _check_no_raw_i18n(page, errors: list[str]) -> None:
    content = page.content()
    raw_keys = re.findall(r"\bnewsforge\.[a-zA-Z]+\b", content)
    if raw_keys:
        # Only fail when the key is visibly rendered to the user.
        visible = []
        for key in sorted(set(raw_keys)):
            if page.get_by_text(key, exact=True).count() > 0:
                visible.append(key)
        if visible:
            errors.append(f"Raw NewsForge i18n keys visible: {visible}")


def run() -> None:
    errors: list[str] = []

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)

        # Desktop pass
        desktop = browser.new_context(viewport={"width": 1366, "height": 900})
        page = desktop.new_page()
        page.goto(f"{BASE_URL}/newsforge")
        page.wait_for_load_state("networkidle", timeout=20000)
        page.screenshot(path=f"{SCREENSHOTS_DIR}/newsforge_desktop.png", full_page=True)

        heading = page.locator("h1").first
        if heading.count() == 0:
            errors.append("NewsForge heading is missing on desktop")

        _check_no_raw_i18n(page, errors)

        # Mobile pass
        mobile = browser.new_context(viewport={"width": 390, "height": 844})
        mpage = mobile.new_page()
        mpage.goto(f"{BASE_URL}/newsforge")
        mpage.wait_for_load_state("networkidle", timeout=20000)
        mpage.screenshot(path=f"{SCREENSHOTS_DIR}/newsforge_mobile_initial.png", full_page=True)

        if mpage.locator("[role='dialog'][aria-modal='true']").count() > 0:
            errors.append("Mobile history sheet is open by default")

        history_btn = mpage.get_by_role("button", name=re.compile(r"History|Lịch sử", re.I))
        if history_btn.count() > 0:
            history_btn.first.click()
            mpage.wait_for_timeout(300)
            mpage.screenshot(path=f"{SCREENSHOTS_DIR}/newsforge_mobile_history_open.png", full_page=True)
            if mpage.locator("[role='dialog'][aria-modal='true']").count() == 0:
                errors.append("Mobile history sheet did not open after tapping history")

        browser.close()

    print(f"Screenshots: {SCREENSHOTS_DIR}")
    _fail(errors)


if __name__ == "__main__":
    run()
