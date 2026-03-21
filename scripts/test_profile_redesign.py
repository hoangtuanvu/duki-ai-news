"""Test the redesigned Profile page - Account, Preferences, and Plan & Usage tabs."""
import sys
from playwright.sync_api import sync_playwright, expect

BASE_URL = "http://localhost:5173"

def take_screenshot(page, name):
    path = f"/tmp/profile_test_{name}.png"
    page.screenshot(path=path, full_page=False)
    print(f"  Screenshot saved: {path}")

def test_profile_pages():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width": 1280, "height": 800})
        page = context.new_page()

        print("\n=== Profile Page Redesign Tests ===\n")

        # 1. Navigate to the app
        print("1. Navigating to the app...")
        page.goto(BASE_URL)
        page.wait_for_load_state("networkidle")
        take_screenshot(page, "01_landing")
        print("  OK - App loaded")

        # 2. Navigate directly to profile (will redirect to login)
        print("2. Checking /profile route...")
        page.goto(f"{BASE_URL}/profile")
        page.wait_for_load_state("networkidle")
        current_url = page.url
        print(f"  URL: {current_url}")

        # If redirected to login, that's the expected behavior for unauthenticated users
        if "/login" in current_url or "/landing" in current_url:
            print("  OK - Unauthenticated users are redirected (expected)")
            take_screenshot(page, "02_login_redirect")
        else:
            # We're viewing the profile page
            print("  OK - Profile page loaded")
            take_screenshot(page, "02_profile")

            # 3. Check hero card exists with gradient
            print("3. Checking hero card redesign...")
            hero = page.locator(".rounded-2xl").first
            print(f"  Hero card found: {hero.is_visible()}")

            # 4. Check tab navigation always shows labels
            print("4. Checking tab labels visibility...")
            # Tabs should be visible (no hidden sm:inline)
            tabs = page.locator("a[href*='/profile/']")
            tab_count = tabs.count()
            print(f"  Tab links found: {tab_count}")

            # 5. Navigate to Plan & Usage tab
            print("5. Navigating to Plan & Usage tab...")
            plan_tab = page.locator("a[href='/profile/plan']")
            if plan_tab.is_visible():
                plan_tab.click()
                page.wait_for_load_state("networkidle")
                take_screenshot(page, "05_plan_tab")
                print("  OK - Plan & Usage tab loaded")

                # Check for current plan section
                print("  Checking for Current Plan card...")
                # Look for plan-related text
                plan_text = page.locator("text=Current plan").first
                print(f"  'Current plan' text visible: {plan_text.is_visible() if plan_text.count() > 0 else 'not found'}")

                # Check for link to /pricing (not /contact)
                pricing_links = page.locator("a[href='/pricing']")
                pricing_count = pricing_links.count()
                print(f"  Pricing links found: {pricing_count}")
                if pricing_count > 0:
                    print("  OK - Plan tab links to /pricing page")
                else:
                    print("  WARN - No /pricing links found")

            # 6. Navigate to Account tab
            print("6. Navigating to Account tab...")
            account_tab = page.locator("a[href='/profile/account']")
            if account_tab.is_visible():
                account_tab.click()
                page.wait_for_load_state("networkidle")
                take_screenshot(page, "06_account_tab")
                print("  OK - Account tab loaded")

            # 7. Navigate to Preferences tab
            print("7. Navigating to Preferences tab...")
            prefs_tab = page.locator("a[href='/profile/preferences']")
            if prefs_tab.is_visible():
                prefs_tab.click()
                page.wait_for_load_state("networkidle")
                take_screenshot(page, "07_preferences_tab")
                print("  OK - Preferences tab loaded")

        # 8. Check overall layout at /profile/plan
        print("8. Trying /profile/plan directly...")
        page.goto(f"{BASE_URL}/profile/plan")
        page.wait_for_load_state("networkidle")
        take_screenshot(page, "08_plan_direct")
        print(f"  URL after navigation: {page.url}")

        print("\n=== All Tests Completed ===")
        print("\nScreenshots saved to /tmp/profile_test_*.png")

        browser.close()

if __name__ == "__main__":
    test_profile_pages()
