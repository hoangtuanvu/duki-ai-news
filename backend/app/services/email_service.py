"""Email service — templated email delivery for onboarding, notifications, and marketing.

Sending strategy (in priority order):
  1. Gmail API  — used when GMAIL_REFRESH_TOKEN is set in config.
                  Authenticates via OAuth2, no password or app-password needed.
  2. SMTP       — fallback when GMAIL_REFRESH_TOKEN is empty and SMTP_HOST is set.
"""

import asyncio
import base64
import html
import logging
import smtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from typing import Optional
from app.config import settings


def escape(value: str) -> str:
    """HTML-escape a string (stdlib, no external deps)."""
    return html.escape(str(value), quote=False)


logger = logging.getLogger(__name__)


# ── Base template ────────────────────────────────────────────────────────────


def _base_template(body_html: str, preheader: str = "") -> str:
    """Wrap content in a consistent brand email shell (dark-mode aware)."""
    return f"""\
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>DukiNews</title>
<style>
  body {{ margin:0; padding:0; font-family:'Inter',Arial,sans-serif; background:#F4F4F5; color:#1A1A1E; }}
  .container {{ max-width:520px; margin:0 auto; padding:40px 16px; }}
  .logo-box {{ text-align:center; margin-bottom:28px; }}
  .logo-icon {{ display:inline-block; background:#2563EB; border-radius:12px; padding:10px 14px; }}
  .logo-icon span {{ color:#fff; font-size:18px; font-weight:700; letter-spacing:1px; }}
  .brand {{ color:#1A1A1E; font-size:22px; font-weight:700; margin:8px 0 0; }}
  .brand b {{ color:#2563EB; }}
  .card {{ background:#fff; border-radius:16px; padding:28px 24px; border:1px solid #E8E8E4; }}
  .btn {{ display:inline-block; background:#2563EB; color:#fff; text-decoration:none; padding:12px 28px; border-radius:12px; font-weight:600; font-size:14px; }}
  .btn-secondary {{ background:#F4F4F5; color:#2563EB; border:1px solid #E8E8E4; }}
  .footer {{ text-align:center; padding:24px 0 8px; color:#9CA3AF; font-size:11px; line-height:1.6; }}
  .footer a {{ color:#6B7280; text-decoration:underline; }}
  .preheader {{ display:none; font-size:1px; color:#F4F4F5; line-height:1px; max-height:0; max-width:0; opacity:0; overflow:hidden; }}
  h2 {{ color:#1A1A1E; font-size:20px; margin:0 0 8px; }}
  p {{ color:#4B5563; font-size:14px; line-height:1.65; margin:0 0 12px; }}
  .muted {{ color:#9CA3AF; font-size:12px; }}
  .highlight {{ color:#2563EB; font-weight:600; }}
  .divider {{ border:none; border-top:1px solid #E8E8E4; margin:20px 0; }}
  ul {{ padding-left:18px; margin:8px 0; }}
  li {{ color:#4B5563; font-size:13px; line-height:1.7; margin:4px 0; }}
  @media(prefers-color-scheme:dark) {{
    body {{ background:#18181B !important; color:#F4F4F5 !important; }}
    .card {{ background:#27272A !important; border-color:#3F3F46 !important; }}
    h2, .brand {{ color:#F4F4F5 !important; }}
    p, li {{ color:#A1A1AA !important; }}
    .btn-secondary {{ background:#3F3F46 !important; color:#60A5FA !important; border-color:#52525B !important; }}
  }}
</style>
</head>
<body>
<div class="preheader">{escape(preheader)}</div>
<div class="container">
  <div class="logo-box">
    <div class="logo-icon"><span>DN</span></div>
    <div class="brand">Duki<b>News</b></div>
  </div>
  {body_html}
  <div class="footer">
    <p>DukiNews — AI-Powered News Intelligence</p>
    <p>
      <a href="{settings.FRONTEND_URL}/profile/account">Manage preferences</a> ·
      <a href="{settings.FRONTEND_URL}/profile/plan">Your plan</a>
    </p>
  </div>
</div>
</body>
</html>"""


# ── Send helpers ─────────────────────────────────────────────────────────────


def _build_mime(to: str, subject: str, html: str, sender: str) -> MIMEMultipart:
    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = sender
    msg["To"] = to
    msg.attach(MIMEText(html, "html"))
    return msg


def _send_via_gmail_api(to: str, subject: str, html: str) -> None:
    """Send using Gmail API (OAuth2 — no password needed)."""
    from google.oauth2.credentials import Credentials
    from googleapiclient.discovery import build

    creds = Credentials(
        token=None,
        refresh_token=settings.GMAIL_REFRESH_TOKEN,
        token_uri="https://oauth2.googleapis.com/token",
        client_id=settings.GOOGLE_CLIENT_ID,
        client_secret=settings.GOOGLE_CLIENT_SECRET,
        scopes=["https://www.googleapis.com/auth/gmail.send"],
    )
    service = build("gmail", "v1", credentials=creds, cache_discovery=False)
    msg = _build_mime(to, subject, html, settings.SMTP_FROM)
    raw = base64.urlsafe_b64encode(msg.as_bytes()).decode()
    service.users().messages().send(userId="me", body={"raw": raw}).execute()


def _send_via_smtp(to: str, subject: str, html: str) -> None:
    """Send using SMTP (App Password fallback)."""
    msg = _build_mime(to, subject, html, settings.SMTP_FROM)
    with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=15) as server:
        server.ehlo()
        server.starttls()
        server.ehlo()
        if settings.SMTP_USER and settings.SMTP_PASSWORD:
            server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
        server.send_message(msg)


def _send_email(to: str, subject: str, html: str) -> None:
    """Dispatch to Gmail API or SMTP based on configuration."""
    if settings.GMAIL_REFRESH_TOKEN:
        try:
            _send_via_gmail_api(to, subject, html)
            return
        except ImportError:
            logger.warning("google packages not installed; falling back to SMTP")
    if settings.SMTP_HOST:
        _send_via_smtp(to, subject, html)
    else:
        raise RuntimeError(
            "No email transport configured. Set GMAIL_REFRESH_TOKEN or SMTP_HOST."
        )


async def send_email(to: str, subject: str, html: str) -> None:
    """Send an email without blocking the event loop."""
    try:
        loop = asyncio.get_running_loop()
        await loop.run_in_executor(None, _send_email, to, subject, html)
        logger.info("Email sent to %s: %s", to, subject)
    except Exception as e:
        logger.error("Failed to send email to %s: %s", to, e)
        raise


# ── Template builders ────────────────────────────────────────────────────────


async def send_verification_email(
    email: str, token: str, name: str | None = None
) -> None:
    """Send email verification link."""
    verify_url = f"{settings.FRONTEND_URL}/verify-email?token={token}"
    display_name = escape(name or "there")
    body = f"""\
<div class="card">
  <h2>Verify your email</h2>
  <p>Hi {display_name}, click the button below to verify your email address and activate your DukiNews account.</p>
  <div style="text-align:center; margin:24px 0;">
    <a href="{verify_url}" class="btn">Verify Email</a>
  </div>
  <p class="muted">This link expires in 24 hours. If you didn't create a DukiNews account, you can safely ignore this email.</p>
</div>"""
    html = _base_template(body, preheader="Confirm your email to get started")
    await send_email(email, "Verify your DukiNews email", html)


async def send_welcome_email(email: str, name: str | None = None) -> None:
    """Welcome email for new registrations."""
    display_name = escape(name or "there")
    body = f"""\
<div class="card">
  <h2>Welcome to DukiNews! 🎉</h2>
  <p>Hi {display_name}, your AI-powered news feed is ready.</p>
  <p>Here's what you can do right away:</p>
  <ul>
    <li><b>Unseen-first feed</b> — never miss a story</li>
    <li><b>AI summaries</b> — get the gist in seconds</li>
    <li><b>Multi-angle analysis</b> — see context, implications &amp; counterpoints</li>
    <li><b>Q&amp;A with any article</b> — ask your own questions</li>
    <li><b>Source trust scores</b> — know your sources</li>
  </ul>
  <div style="text-align:center; margin:24px 0;">
    <a href="{settings.FRONTEND_URL}/feeds" class="btn">Read Your First Article →</a>
  </div>
  <p class="muted">Tip: Complete onboarding to personalize your feed with your favorite topics.</p>
</div>"""
    html = _base_template(body, preheader="Your AI-powered news feed is ready")
    await send_email(email, "Welcome to DukiNews — your AI news feed is ready!", html)


async def send_news_digest_email(
    email: str,
    name: str | None,
    articles: list[dict],
) -> None:
    """Daily/weekly news digest — list of personalized unseen articles.

    articles: list of {"title": str, "source_name": str, "id": str, "trust_score": float}
    """
    display_name = escape(name or "there")
    count = len(articles)
    items_html = ""
    for art in articles[:10]:
        title = escape(art.get("title", "Untitled"))
        source = escape(art.get("source_name", ""))
        trust = art.get("trust_score", 0)
        trust_pct = round(trust * 100)
        article_url = f"{settings.FRONTEND_URL}/article/{art['id']}"
        trust_color = (
            "#22C55E"
            if trust_pct >= 80
            else "#F59E0B"
            if trust_pct >= 50
            else "#EF4444"
        )
        items_html += f"""\
<tr>
  <td style="padding:10px 0; border-bottom:1px solid #E8E8E4;">
    <a href="{article_url}" style="color:#1A1A1E; text-decoration:none; font-size:14px; font-weight:500; line-height:1.4; display:block;">{title}</a>
    <span style="color:#9CA3AF; font-size:12px;">{source}</span>
    <span style="color:{trust_color}; font-size:11px; font-weight:600; margin-left:8px;">🛡 {trust_pct}%</span>
  </td>
</tr>"""

    body = f"""\
<div class="card">
  <h2>📰 Your News Digest</h2>
  <p>Hi {display_name}, you have <span class="highlight">{count} unseen article{"s" if count != 1 else ""}</span> waiting for you.</p>
  <table style="width:100%; border-collapse:collapse;">
    {items_html}
  </table>
  <div style="text-align:center; margin:24px 0;">
    <a href="{settings.FRONTEND_URL}/feeds" class="btn">Read All Stories →</a>
  </div>
</div>"""
    html = _base_template(body, preheader=f"{count} stories curated for you")
    await send_email(email, f"📰 Your DukiNews Digest — {count} stories", html)


async def send_feature_announcement_email(
    email: str,
    name: str | None,
    feature_title: str,
    feature_description: str,
    cta_text: str = "Try It Now",
    cta_url: str | None = None,
) -> None:
    """Announce a new feature or upcoming feature to users."""
    display_name = escape(name or "there")
    link = cta_url or f"{settings.FRONTEND_URL}/feeds"
    body = f"""\
<div class="card">
  <h2>✨ New Feature: {escape(feature_title)}</h2>
  <p>Hi {display_name},</p>
  <p>{escape(feature_description)}</p>
  <div style="text-align:center; margin:24px 0;">
    <a href="{link}" class="btn">{escape(cta_text)} →</a>
  </div>
  <p class="muted">This is a product update from DukiNews. You can manage your email preferences in your profile settings.</p>
</div>"""
    html = _base_template(body, preheader=f"New: {feature_title}")
    await send_email(email, f"✨ DukiNews — {feature_title}", html)


async def send_usage_warning_email(
    email: str,
    name: str | None,
    usage_type: str,
    used: int,
    limit: int,
    plan: str,
) -> None:
    """Warn user approaching AI usage limits."""
    display_name = escape(name or "there")
    remaining = limit - used
    body = f"""\
<div class="card">
  <h2>⚠️ {escape(usage_type.title())} Usage Alert</h2>
  <p>Hi {display_name}, you have <span class="highlight">{remaining}</span> {escape(usage_type)} requests remaining this month ({used}/{limit} used).</p>
  <p>Upgrade your plan for higher limits and unlock more AI features.</p>
  <div style="text-align:center; margin:24px 0;">
    <a href="{settings.FRONTEND_URL}/pricing" class="btn">View Plans →</a>
  </div>
  <p class="muted">Current plan: {escape(plan.title())}</p>
</div>"""
    html = _base_template(
        body, preheader=f"{remaining} {usage_type} requests remaining"
    )
    await send_email(email, f"⚠️ DukiNews — {usage_type.title()} usage alert", html)


async def send_credits_purchase_email(
    email: str,
    name: str | None,
    credits_added: int,
    total_credits: int,
) -> None:
    """Confirm credit purchase/top-up."""
    display_name = escape(name or "there")
    body = f"""\
<div class="card">
  <h2>🎉 Credits Added!</h2>
  <p>Hi {display_name}, <span class="highlight">{credits_added} credits</span> have been added to your account.</p>
  <p>Your current balance: <b>{total_credits} credits</b></p>
  <div style="text-align:center; margin:24px 0;">
    <a href="{settings.FRONTEND_URL}/feeds" class="btn">Start Reading →</a>
  </div>
  <p class="muted">Credits are used for AI summaries, Q&amp;A, and other AI features.</p>
</div>"""
    html = _base_template(
        body, preheader=f"{credits_added} credits added to your account"
    )
    await send_email(
        email, f"🎉 {credits_added} credits added to your DukiNews account", html
    )


async def send_business_verification_email(
    email: str, token: str, name: str | None = None, domain: str | None = None
) -> None:
    """Send business/organization email verification for enterprise accounts."""
    verify_url = f"{settings.FRONTEND_URL}/auth/verify-business?token={token}"
    display_name = escape(name or "there")
    domain_hint = f" ({escape(domain)})" if domain else ""
    body = f"""\
<div class="card">
  <h2>🏢 Verify Your Business Email</h2>
  <p>Hi {display_name}, click the button below to verify your business email address{domain_hint} and unlock organization features.</p>
  <div style="text-align:center; margin:24px 0;">
    <a href="{verify_url}" class="btn">Verify Business Email</a>
  </div>
  <p>Once verified, you'll get access to:</p>
  <ul>
    <li>Organization dashboard</li>
    <li>Team credit sharing</li>
    <li>Verified business badge</li>
  </ul>
  <p class="muted">This link expires in 48 hours.</p>
</div>"""
    html = _base_template(body, preheader="Verify your business email for DukiNews")
    await send_email(email, "🏢 Verify your business email — DukiNews", html)


async def send_admin_broadcast_email(
    email: str,
    name: str | None,
    subject: str,
    message_html: str,
) -> None:
    """Admin broadcast — custom message to users."""
    display_name = escape(name or "there")
    body = f"""\
<div class="card">
  <p>Hi {display_name},</p>
  {message_html}
  <hr class="divider">
  <p class="muted">This message was sent by the DukiNews team.</p>
</div>"""
    html = _base_template(body, preheader=subject[:100])
    await send_email(email, subject, html)
