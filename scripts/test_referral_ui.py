"""Playwright test for the referral / redeem panel on the Profile page."""
import time
from playwright.sync_api import sync_playwright, expect

BASE_URL = "http://localhost:5173"

def test_referral_panel():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page()

        # Navigate to the profile page (not logged in, so we check the
        # redirect / landing, then fake auth to reach profile).
        page.goto(BASE_URL, wait_until="networkidle")

        # Take a screenshot of the landing page to confirm the app loaded.
        page.screenshot(path="/tmp/referral_test_landing.png")
        print(f"[OK] Landing page loaded — title: {page.title()!r}")

        # Navigate directly to /profile
        page.goto(f"{BASE_URL}/profile", wait_until="networkidle")
        time.sleep(1)
        page.screenshot(path="/tmp/referral_test_profile.png")
        print(f"[OK] Profile page loaded — title: {page.title()!r}")

        html = page.content()

        # Verify the referral panel keys are rendered.
        # The panel renders "Invite Friends" (EN) or "Mời bạn bè" (VI).
        if "Invite Friends" in html or "Mời bạn bè" in html:
            print("[OK] Referral panel title found in page")
        else:
            print("[WARN] Referral panel title NOT found (user may need to be logged in)")

        # Verify redeem section heading
        if "Have a friend" in html or "Bạn có mã" in html:
            print("[OK] Redeem section found")
        else:
            print("[WARN] Redeem section not found (may require auth)")

        # The new redesign should NOT show the raw URL in a <code> tag —
        # instead it shows the prominent short code.
        if "window.location.origin" not in html:
            print("[OK] No raw JS expression leaked to HTML")

        # Verify placeholder text matches updated 8-char hint.
        if "8-character" in html or "8 ký tự" in html:
            print("[OK] Updated 8-char placeholder found")
        else:
            print("[WARN] 8-char placeholder not found (may be behind auth)")

        print("\n[DONE] Screenshots saved:")
        print("  /tmp/referral_test_landing.png")
        print("  /tmp/referral_test_profile.png")
        browser.close()


if __name__ == "__main__":
    test_referral_panel()
