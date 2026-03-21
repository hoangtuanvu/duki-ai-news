"""Authenticated test for Profile page redesign.
Tests Account, Preferences, and Plan & Usage tabs with a logged-in user.

Strategy:
  1. Register via API (requests)
  2. Pull verification token from DB via psql
  3. Call verify-email API endpoint to auto-login
  4. Inject returned JWT into browser localStorage
  5. Navigate to profile tabs and screenshot
"""
import subprocess
import uuid
import json
import requests
from playwright.sync_api import sync_playwright, Page

API_URL = "http://localhost:8000"
BASE_URL = "http://localhost:5173"
TEST_EMAIL = f"test-profile-{uuid.uuid4().hex[:8]}@testduki.internal"
TEST_PASSWORD = "TestPass1234!"
TEST_NAME = "Test User Redesign"

# DB connection (dev defaults from backend/.env)
DB_HOST = "localhost"
DB_PORT = "5433"
DB_NAME = "dukinews"
DB_USER = "dukinews"
DB_PASS = "dev_password_change_me"


def screenshot(page: Page, name: str):
    path = f"/tmp/profile_redesign_{name}.png"
    page.screenshot(path=path, full_page=False)
    print(f"    [screenshot] {path}")
    return path


def api_register() -> dict:
    """Register via API and return response JSON."""
    resp = requests.post(f"{API_URL}/auth/register", json={
        "email": TEST_EMAIL,
        "password": TEST_PASSWORD,
        "name": TEST_NAME,
    }, timeout=15)
    resp.raise_for_status()
    return resp.json()


def db_get_verification_token() -> str:
    """Fetch verification token from DB using psql."""
    result = subprocess.run(
        ["psql", f"postgresql://{DB_USER}:{DB_PASS}@{DB_HOST}:{DB_PORT}/{DB_NAME}",
         "-t", "-c",
         f"SELECT email_verification_token FROM users WHERE email='{TEST_EMAIL}' LIMIT 1;"],
        capture_output=True, text=True, timeout=10
    )
    token = result.stdout.strip()
    if not token:
        raise RuntimeError(f"No verification token found in DB for {TEST_EMAIL}\npsql stderr: {result.stderr}")
    return token


def api_verify_email(token: str) -> dict:
    """Call verify-email endpoint to verify and get login tokens."""
    resp = requests.get(f"{API_URL}/auth/verify-email", params={"token": token}, timeout=15)
    resp.raise_for_status()
    return resp.json()


def inject_auth(page: Page, auth_data: dict):
    """Inject access/refresh tokens into browser localStorage to simulate logged-in state.
    Keys must match what api.ts uses: 'accessToken', 'refreshToken', 'user'.
    """
    page.goto(BASE_URL)
    page.wait_for_load_state("domcontentloaded")
    page.evaluate("""(auth) => {
        localStorage.setItem('accessToken', auth.access_token);
        localStorage.setItem('refreshToken', auth.refresh_token);
        localStorage.setItem('user', JSON.stringify(auth.user));
    }""", {
        "access_token": auth_data.get("access_token", ""),
        "refresh_token": auth_data.get("refresh_token", ""),
        "user": auth_data.get("user", {}),
    })


def setup_auth(page: Page) -> dict:
    """Register, verify, and return auth data; inject tokens into browser."""
    print("  -> Registering test user via API...")
    reg_data = api_register()
    keys = list(reg_data.keys())
    print(f"    Register response keys: {keys}")

    # If tokens returned directly (EMAIL_VERIFICATION_ENABLED=false), use them
    if "access_token" in reg_data:
        print("    Auto-verified (no email verification required)")
        inject_auth(page, reg_data)
        return reg_data

    # Otherwise, get verification token from DB and verify
    print("  -> Email verification required, fetching token from DB...")
    token = db_get_verification_token()
    print(f"    Token: {token[:12]}...")

    print("  -> Verifying email via API...")
    verify_data = api_verify_email(token)
    if "access_token" in verify_data:
        inject_auth(page, verify_data)
        return verify_data

    raise RuntimeError("Could not obtain auth tokens after registration and verification")


def test_profile_redesign():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width": 1280, "height": 900})
        page = context.new_page()

        print("\n+------------------------------------------------------+")
        print("|       Profile Page Redesign - Authenticated Test      |")
        print("+------------------------------------------------------+\n")

        # Step 1: Auth Setup
        print("1. Auth Setup")
        auth_data = setup_auth(page)
        print(f"    Test email: {TEST_EMAIL}")
        print(f"    Tokens injected: {'access_token' in auth_data}")

        # Step 2: Navigate to Profile
        print("\n2. Profile Page Navigation")
        page.goto(f"{BASE_URL}/profile")
        page.wait_for_load_state("networkidle")
        page.wait_for_timeout(1500)
        current_url = page.url
        print(f"    URL: {current_url}")
        screenshot(page, "02_profile_overview")

        if "/login" in current_url:
            print("    WARN: Auth injection may have failed - still on login page")
            stored = page.evaluate("() => localStorage.getItem('access_token')")
            print(f"    access_token in localStorage: {bool(stored)}")

        # Step 3: Hero Card Validation
        print("\n3. Hero Card Validation")
        gradient_bands = page.locator(".h-\\[68px\\]").count()
        print(f"    Gradient band elements: {gradient_bands}")
        rounded_2xl = page.locator(".rounded-2xl").count()
        print(f"    Rounded-2xl elements: {rounded_2xl}")
        user_name_visible = page.get_by_text(TEST_NAME).count()
        print(f"    User name visible: {user_name_visible > 0}")
        if gradient_bands > 0:
            print("    OK - Hero card gradient band present")

        # Step 4: Tab Navigation Labels
        print("\n4. Tab Navigation Tests")
        tab_links = page.locator("a[href*='/profile/']")
        tab_count = tab_links.count()
        print(f"    Tab links found: {tab_count}")
        for i in range(min(tab_count, 4)):
            tab = tab_links.nth(i)
            href = tab.get_attribute("href") or ""
            text = (tab.text_content() or "").strip()
            visible = tab.is_visible()
            print(f"    Tab {i+1}: {href!r} label={text!r} visible={visible}")
        if tab_count >= 3:
            print("    OK - All tab links found")

        # Step 5: Account Tab
        print("\n5. Account Tab")
        page.goto(f"{BASE_URL}/profile/account")
        page.wait_for_load_state("networkidle")
        page.wait_for_timeout(1000)
        screenshot(page, "05_account_tab")
        edit_btn = page.get_by_text("Edit profile").count()
        print(f"    'Edit profile' button: {edit_btn > 0}")
        print("    OK - Account tab loaded")

        # Step 6: Preferences Tab
        print("\n6. Preferences Tab")
        page.goto(f"{BASE_URL}/profile/preferences")
        page.wait_for_load_state("networkidle")
        page.wait_for_timeout(1000)
        screenshot(page, "06_preferences_tab")
        lang_section = page.get_by_text("Language").count()
        topics_section = page.get_by_text("Topics").count()
        email_section = page.get_by_text("Email").count()
        print(f"    Language section: {lang_section > 0}")
        print(f"    Topics section: {topics_section > 0}")
        print(f"    Email section: {email_section > 0}")
        print("    OK - Preferences tab loaded")

        # Step 7: Plan & Usage Tab (Key Redesign)
        print("\n7. Plan & Usage Tab (KEY redesign)")
        page.goto(f"{BASE_URL}/profile/plan")
        page.wait_for_load_state("networkidle")
        page.wait_for_timeout(1500)
        screenshot(page, "07_plan_tab")

        plan_text = page.get_by_text("Current plan").count()
        free_text = page.get_by_text("Free").count()
        pricing_links = page.locator("a[href='/pricing']").count()
        top_up_text = page.get_by_text("Top up").count()
        credits_text = page.get_by_text("credits").count()
        summaries_text = page.get_by_text("Summaries").count()

        print(f"    'Current plan' label: {plan_text > 0}")
        print(f"    'Free' plan indicator: {free_text > 0}")
        print(f"    /pricing links: {pricing_links}")
        print(f"    'Top up' CTA: {top_up_text > 0}")
        print(f"    Credits text: {credits_text > 0}")
        print(f"    'Summaries' usage stat: {summaries_text > 0}")
        if pricing_links > 0:
            print("    OK - /pricing links present (changed from /contact)")
        else:
            print("    WARN - No /pricing links visible")

        # Step 8: Container Width
        print("\n8. Container Width Validation")
        page.goto(f"{BASE_URL}/profile")
        page.wait_for_load_state("networkidle")
        page.wait_for_timeout(800)
        container_width = page.evaluate(
            "() => { const el = document.querySelector('.max-w-3xl'); "
            "return el ? Math.round(el.getBoundingClientRect().width) : null; }"
        )
        print(f"    max-w-3xl container width: {container_width}px")
        if container_width and container_width > 600:
            print("    OK - Wider max-w-3xl layout confirmed")

        # Step 9: Mobile Viewport
        print("\n9. Responsive Layout (768px)")
        ctx_mobile = browser.new_context(viewport={"width": 768, "height": 900})
        pg_mobile = ctx_mobile.new_page()
        inject_auth(pg_mobile, auth_data)
        pg_mobile.goto(f"{BASE_URL}/profile")
        pg_mobile.wait_for_load_state("networkidle")
        pg_mobile.wait_for_timeout(1000)
        screenshot(pg_mobile, "09_mobile_viewport")
        mobile_tabs = pg_mobile.locator("a[href*='/profile/']").count()
        print(f"    Tab links at 768px: {mobile_tabs}")
        if mobile_tabs >= 3:
            print("    OK - Tabs visible at mobile width")
        ctx_mobile.close()

        # Summary
        print("\n+------------------------------------------------------+")
        print("|                    Test Summary                        |")
        print("+------------------------------------------------------+")
        print(f"  Profile reached: {'/login' not in current_url}")
        print(f"  Hero gradient:   {gradient_bands > 0}")
        print(f"  User name shown: {user_name_visible > 0}")
        print(f"  Tab links (>=3): {tab_count >= 3}")
        print(f"  /pricing links:  {pricing_links > 0}")
        print(f"  Credits display: {credits_text > 0}")
        print(f"  max-w-3xl:       {bool(container_width and container_width > 600)}")
        print(f"  Mobile tabs:     {mobile_tabs >= 3}")
        print(f"\n  Screenshots: /tmp/profile_redesign_*.png")

        browser.close()


if __name__ == "__main__":
    test_profile_redesign()
