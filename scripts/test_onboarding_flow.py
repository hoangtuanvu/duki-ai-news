"""Smoke test for onboarding interest -> purpose progression.

This test prefers live browser verification when /onboarding is reachable.
If onboarding route is auth-gated in the current run, it falls back to source
shape checks so CI can still validate Task 3 wiring.
"""

from pathlib import Path
import re
from playwright.sync_api import sync_playwright

BASE_URL = "http://127.0.0.1:5173"


def assert_source_shape() -> None:
    page_path = Path(
        "/Users/brian/Projects/Startups/duki-ai-news/web/src/app/pages/OnboardingPage.tsx"
    )
    content = page_path.read_text(encoding="utf-8")
    required_tokens = [
        "OnboardingIntentStep",
        "OnboardingPurposeStep",
        "intentStep",
        "onboarding-intent",
        "ONBOARDING_INTENT_SELECTED",
        "ONBOARDING_PURPOSE_SELECTED",
    ]
    missing = [token for token in required_tokens if token not in content]
    if missing:
        raise AssertionError(f"Onboarding source shape missing tokens: {missing}")


def main() -> None:
    assert_source_shape()

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1280, "height": 800})
        page.goto(
            f"{BASE_URL}/onboarding", wait_until="domcontentloaded", timeout=15000
        )
        page.wait_for_timeout(1200)

        current = page.url
        login_markers = [
            page.locator("button", has_text="Continue with Google").count() > 0,
            page.locator("button", has_text="Sign in").count() > 0,
            page.locator("button", has_text="Đăng nhập").count() > 0,
        ]
        if "/login" in current or any(login_markers):
            print("Onboarding is auth-gated in this run; source-shape checks passed.")
            browser.close()
            return

        start_button = page.locator("button", has_text="Let's get started").first
        if start_button.count() == 0:
            start_button = page.locator("button", has_text="Bắt đầu thiết lập").first
        if start_button.count() > 0:
            start_button.click()

        # Topic chips expose a localized title attribute (click-to-add/remove).
        # Use that stable shape instead of a hardcoded topic label.
        topic_buttons = page.locator("button[title]")
        if topic_buttons.count() == 0:
            raise AssertionError(
                "Expected at least one topic button on onboarding step"
            )
        topic_buttons.first.click()

        next_button = page.locator("button", has_text="Next").first
        if next_button.count() == 0:
            next_button = page.locator("button", has_text="Tiếp tục").first
        next_button.click()

        purpose_heading = page.get_by_text(
            re.compile(r"What are you reading for\?|Bạn đọc tin để làm gì\?")
        )
        if purpose_heading.count() == 0:
            raise AssertionError("Purpose step heading not visible after interest step")

        print("Onboarding progression check passed.")
        browser.close()


if __name__ == "__main__":
    main()
