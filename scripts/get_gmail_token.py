#!/usr/bin/env python3
"""
One-time helper: obtain a Gmail API OAuth2 refresh token.

Usage
-----
  cd /path/to/duki-ai-news
  python scripts/get_gmail_token.py

What it does
------------
1. Reads GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET from backend/.env (or env vars).
2. Opens a local browser to Google's consent screen.
3. Writes the refresh token to stdout.
4. Copy the printed value into backend/.env as GMAIL_REFRESH_TOKEN=<value>.

Prerequisites
-------------
- The Google Cloud project for these credentials must enable the Gmail API.
  Open: https://console.cloud.google.com/apis/library/gmail.googleapis.com
- The OAuth2 client type must be "Web application" or "Desktop app".
- Add "http://localhost:8888/" as an authorised redirect URI in the OAuth client.
  (Google Cloud Console > Credentials > your OAuth 2.0 Client ID > Edit > Redirect URIs)
"""

import os
import sys

# ── Try to load backend/.env ─────────────────────────────────────────────────
_env_path = os.path.join(os.path.dirname(__file__), "..", "backend", ".env")
if os.path.exists(_env_path):
    with open(_env_path) as _fh:
        for _line in _fh:
            _line = _line.strip()
            if _line and not _line.startswith("#") and "=" in _line:
                _k, _, _v = _line.partition("=")
                os.environ.setdefault(_k.strip(), _v.strip())

CLIENT_ID = os.environ.get("GOOGLE_CLIENT_ID", "")
CLIENT_SECRET = os.environ.get("GOOGLE_CLIENT_SECRET", "")

if not CLIENT_ID or not CLIENT_SECRET:
    print(
        "ERROR: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set in backend/.env"
    )
    sys.exit(1)

try:
    from google_auth_oauthlib.flow import InstalledAppFlow
except ImportError:
    print("ERROR: google-auth-oauthlib is not installed.")
    print("  Run: pip install google-auth-oauthlib")
    sys.exit(1)

# Gmail send-only scope
SCOPES = ["https://www.googleapis.com/auth/gmail.send"]

client_config = {
    "installed": {
        "client_id": CLIENT_ID,
        "client_secret": CLIENT_SECRET,
        "auth_uri": "https://accounts.google.com/o/oauth2/auth",
        "token_uri": "https://oauth2.googleapis.com/token",
        "redirect_uris": ["http://localhost:8888/"],
    }
}

print("Opening browser for Google OAuth2 consent…")
print(
    "Make sure http://localhost:8888/ is an authorised redirect URI in your OAuth client.\n"
)

flow = InstalledAppFlow.from_client_config(client_config, scopes=SCOPES)
creds = flow.run_local_server(port=8888, prompt="consent", access_type="offline")

print("\n" + "=" * 60)
print("SUCCESS! Add this line to backend/.env:\n")
print(f"GMAIL_REFRESH_TOKEN={creds.refresh_token}")
print("=" * 60)
print("\nYou can now disable SMTP settings if desired (leave SMTP_HOST blank).")
