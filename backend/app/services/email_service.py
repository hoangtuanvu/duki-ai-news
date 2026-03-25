"""Email service - templated email delivery for onboarding, notifications, and marketing.

Sending strategy (in priority order):
    1. Gmail API  - used when GMAIL_REFRESH_TOKEN is set in config.
                    Authenticates via OAuth2, no password or app-password needed.
    2. SMTP       - fallback when GMAIL_REFRESH_TOKEN is empty and SMTP_HOST is set.
"""

import asyncio
import base64
import html
import logging
import smtplib
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from app.config import settings


def escape(value: str) -> str:
    """HTML-escape a string (stdlib, no external deps)."""
    return html.escape(str(value), quote=False)


logger = logging.getLogger(__name__)

# Disable Gmail transport for the running process after a hard OAuth token error
# (e.g. invalid_grant) to avoid repeated failures and latency on every email send.
_GMAIL_DISABLED_FOR_PROCESS = False

# Module-level Gmail API service cache — avoids a Discovery API round-trip on
# every outgoing email (each build() call fetches the discovery document).
_GMAIL_SERVICE_CACHE: dict = {}


def _is_gmail_auth_failure(exc: Exception) -> bool:
    msg = str(exc).lower()
    return any(
        token in msg
        for token in (
            "invalid_grant",
            "invalid_client",
            "unauthorized_client",
        )
    )


def get_email_transport_diagnostic() -> dict[str, bool | str]:
    """Return the effective email transport readiness for diagnostics/admin checks."""
    gmail_token_present = bool((settings.GMAIL_REFRESH_TOKEN or "").strip())
    gmail_client_id_present = bool((settings.GOOGLE_CLIENT_ID or "").strip())
    gmail_client_secret_present = bool((settings.GOOGLE_CLIENT_SECRET or "").strip())
    gmail_oauth_ready = (
        gmail_token_present and gmail_client_id_present and gmail_client_secret_present
    )
    smtp_host_configured = bool((settings.SMTP_HOST or "").strip())
    smtp_auth_configured = bool(
        (settings.SMTP_USER or "").strip() and (settings.SMTP_PASSWORD or "").strip()
    )

    if gmail_oauth_ready and not _GMAIL_DISABLED_FOR_PROCESS:
        active_transport = "gmail"
    elif smtp_host_configured:
        active_transport = "smtp"
    else:
        active_transport = "none"

    return {
        "gmail_token_present": gmail_token_present,
        "gmail_client_id_present": gmail_client_id_present,
        "gmail_client_secret_present": gmail_client_secret_present,
        "gmail_oauth_ready": gmail_oauth_ready,
        "gmail_disabled_for_process": _GMAIL_DISABLED_FOR_PROCESS,
        "smtp_host_configured": smtp_host_configured,
        "smtp_auth_configured": smtp_auth_configured,
        "transport_configured": active_transport != "none",
        "active_transport": active_transport,
    }


# -- Localization + shared email shell ----------------------------------------


def _normalize_locale(locale: str | None) -> str:
    raw = (locale or "en").strip().lower()
    if raw.startswith("vi"):
        return "vi"
    return "en"


def _text(locale: str, en: str, vi: str) -> str:
    return vi if locale == "vi" else en


def _safe_name(name: str | None, locale: str) -> str:
    fallback = _text(locale, "there", "ban")
    cleaned = (name or "").strip()
    return escape(cleaned or fallback)


def _base_template(body_html: str, preheader: str = "", locale: str = "en") -> str:
    """Wrap content in a consistent, high-contrast email shell."""
    lang = _normalize_locale(locale)
    footer_title = _text(
        lang,
        "DukiAINews - AI-Powered News Intelligence",
        "DukiAINews - Bản tin thông minh được hỗ trợ bởi AI",
    )
    manage_prefs = _text(lang, "Manage preferences", "Quản lý tùy chọn")
    plan_label = _text(lang, "Your plan", "Gói hiện tại")
    support_label = _text(lang, "Support", "Hỗ trợ")

    return f"""\
<!DOCTYPE html>
<html lang="{lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>DukiAINews</title>
<style>
    :root {{ color-scheme: light dark; }}
    body {{ margin:0; padding:0; background:#EEF2FF; color:#0F172A; font-family:'Segoe UI',Roboto,Arial,sans-serif; }}
    .preheader {{ display:none; font-size:1px; color:#EEF2FF; line-height:1px; max-height:0; max-width:0; opacity:0; overflow:hidden; }}
    .outer {{ width:100%; padding:28px 12px; box-sizing:border-box; }}
    .container {{ max-width:560px; margin:0 auto; }}
    .brand {{ margin:0 0 14px; }}
    .brand-chip {{ display:inline-flex; align-items:center; gap:8px; background:#111827; color:#FFFFFF; border-radius:999px; padding:8px 12px; font-size:12px; font-weight:700; letter-spacing:0.4px; }}
    .brand-mark {{ display:inline-flex; align-items:center; justify-content:center; width:20px; height:20px; border-radius:6px; background:#2563EB; color:#FFFFFF; font-size:11px; font-weight:700; }}
    .card {{ background:#FFFFFF; border:1px solid #DCE3F4; border-radius:18px; overflow:hidden; box-shadow:0 12px 40px rgba(15,23,42,0.08); }}
    .card-top {{ height:6px; background:linear-gradient(90deg,#1D4ED8 0%,#0EA5E9 50%,#22C55E 100%); }}
    .card-body {{ padding:28px 24px 24px; }}
    h2 {{ margin:0 0 10px; color:#0F172A; font-size:24px; line-height:1.3; font-weight:700; letter-spacing:-0.01em; }}
    p {{ margin:0 0 12px; color:#334155; font-size:14px; line-height:1.65; }}
    .muted {{ color:#64748B; font-size:12px; line-height:1.6; }}
    .highlight {{ color:#1D4ED8; font-weight:700; }}
        .btn-wrap {{ text-align:center; margin:22px 0 10px; }}
        .btn {{
            display:inline-block;
            text-decoration:none;
            color:#FFFFFF !important;
            background:#1D4ED8;
            background-image:linear-gradient(135deg,#1D4ED8 0%,#2563EB 52%,#0EA5E9 100%);
            border:1px solid #1E40AF;
            border-radius:999px;
            padding:13px 24px;
            min-width:172px;
            box-sizing:border-box;
            text-align:center;
            font-size:14px;
            line-height:1.2;
            font-weight:800;
            letter-spacing:0.2px;
            box-shadow:0 10px 22px rgba(37,99,235,0.30), inset 0 1px 0 rgba(255,255,255,0.24);
        }}
        .btn:visited {{ color:#FFFFFF !important; }}
    .section {{ margin:16px 0; }}
    .divider {{ border:none; border-top:1px solid #E2E8F0; margin:16px 0; }}
    ul {{ margin:10px 0; padding-left:18px; }}
    li {{ margin:6px 0; color:#334155; font-size:13px; line-height:1.6; }}
    table {{ width:100%; border-collapse:collapse; }}
    .table-row {{ border-bottom:1px solid #E2E8F0; }}
    .table-title {{ color:#0F172A; font-size:14px; font-weight:600; text-decoration:none; line-height:1.45; display:block; }}
    .tag {{ display:inline-block; border-radius:999px; padding:2px 9px; font-size:11px; font-weight:700; line-height:1.4; margin:2px 6px 2px 0; }}
    .card-mini {{ background:#F8FAFC; border:1px solid #E2E8F0; border-radius:12px; padding:14px; }}
    .stats {{ width:100%; }}
    .stats td {{ width:50%; padding:8px; }}
    .stat-box {{ background:#F8FAFC; border:1px solid #E2E8F0; border-radius:10px; padding:14px; text-align:center; }}
    .stat-value {{ font-size:28px; line-height:1.1; font-weight:800; color:#1D4ED8; }}
    .stat-label {{ font-size:12px; color:#64748B; margin-top:4px; }}
    .footer {{ text-align:center; padding:16px 6px 4px; color:#64748B; font-size:11px; line-height:1.7; }}
    .footer a {{ color:#475569; text-decoration:underline; }}
    @media (max-width: 480px) {{
      .card-body {{ padding:22px 18px 20px; }}
      h2 {{ font-size:21px; }}
    .btn {{ width:100%; min-width:0; box-sizing:border-box; }}
      .stats td {{ display:block; width:100%; box-sizing:border-box; }}
    }}
    @media (prefers-color-scheme: dark) {{
      body {{ background:#020617 !important; color:#E2E8F0 !important; }}
      .brand-chip {{ background:#0F172A !important; }}
      .card {{ background:#0F172A !important; border-color:#1E293B !important; box-shadow:none !important; }}
      h2 {{ color:#F8FAFC !important; }}
      p, li {{ color:#CBD5E1 !important; }}
      .muted {{ color:#94A3B8 !important; }}
      .table-row {{ border-bottom-color:#1E293B !important; }}
      .table-title {{ color:#E2E8F0 !important; }}
      .card-mini, .stat-box {{ background:#0B1220 !important; border-color:#1E293B !important; }}
      .stat-label {{ color:#94A3B8 !important; }}
            .btn {{
                background:#2563EB !important;
                background-image:linear-gradient(135deg,#2563EB 0%,#3B82F6 54%,#38BDF8 100%) !important;
                border-color:#1D4ED8 !important;
                box-shadow:0 10px 22px rgba(37,99,235,0.36), inset 0 1px 0 rgba(255,255,255,0.14) !important;
            }}
      .footer a {{ color:#CBD5E1 !important; }}
    }}
</style>
</head>
<body>
    <div class="preheader">{escape(preheader)}</div>
    <div class="outer">
      <div class="container">
        <div class="brand">
          <span class="brand-chip"><span class="brand-mark">DN</span> DukiAINews</span>
        </div>
        <div class="card">
          <div class="card-top"></div>
          <div class="card-body">
            {body_html}
          </div>
        </div>
        <div class="footer">
          <p>{footer_title}</p>
          <p>
            <a href="{settings.FRONTEND_URL}/profile/account">{manage_prefs}</a> ·
            <a href="{settings.FRONTEND_URL}/profile/plan">{plan_label}</a> ·
            <a href="{settings.FRONTEND_URL}/contact">{support_label}</a>
          </p>
        </div>
      </div>
    </div>
</body>
</html>"""


# -- Send helpers --------------------------------------------------------------


def _build_mime(to: str, subject: str, html_content: str, sender: str) -> MIMEMultipart:
    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = sender
    msg["To"] = to
    msg.attach(MIMEText(html_content, "html"))
    return msg


def _get_gmail_service():
    """Return a cached Gmail API service, building it once per process."""
    from google.oauth2.credentials import Credentials
    from googleapiclient.discovery import build

    cache_key = (
        settings.GOOGLE_CLIENT_ID,
        settings.GMAIL_REFRESH_TOKEN[:8] if settings.GMAIL_REFRESH_TOKEN else "",
    )
    if cache_key not in _GMAIL_SERVICE_CACHE:
        creds = Credentials(
            token=None,
            refresh_token=settings.GMAIL_REFRESH_TOKEN,
            token_uri="https://oauth2.googleapis.com/token",
            client_id=settings.GOOGLE_CLIENT_ID,
            client_secret=settings.GOOGLE_CLIENT_SECRET,
            scopes=["https://www.googleapis.com/auth/gmail.send"],
        )
        _GMAIL_SERVICE_CACHE[cache_key] = build(
            "gmail", "v1", credentials=creds, cache_discovery=True
        )
    return _GMAIL_SERVICE_CACHE[cache_key]


def _send_via_gmail_api(to: str, subject: str, html_content: str) -> None:
    """Send using Gmail API (OAuth2 - no password needed)."""
    service = _get_gmail_service()
    msg = _build_mime(to, subject, html_content, settings.SMTP_FROM)
    raw = base64.urlsafe_b64encode(msg.as_bytes()).decode()
    service.users().messages().send(userId="me", body={"raw": raw}).execute()


def _send_via_smtp(to: str, subject: str, html_content: str) -> None:
    """Send using SMTP (App Password fallback)."""
    msg = _build_mime(to, subject, html_content, settings.SMTP_FROM)
    timeout_seconds = 15

    def _send_on_port(port: int) -> None:
        if int(port) == 465:
            with smtplib.SMTP_SSL(
                settings.SMTP_HOST, port, timeout=timeout_seconds
            ) as server:
                server.ehlo()
                if settings.SMTP_USER and settings.SMTP_PASSWORD:
                    server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
                server.send_message(msg)
        else:
            with smtplib.SMTP(
                settings.SMTP_HOST, port, timeout=timeout_seconds
            ) as server:
                server.ehlo()
                server.starttls()
                server.ehlo()
                if settings.SMTP_USER and settings.SMTP_PASSWORD:
                    server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
                server.send_message(msg)

    primary_port = int(settings.SMTP_PORT)
    fallback_port = 465 if primary_port == 587 else 587 if primary_port == 465 else None

    try:
        _send_on_port(primary_port)
    except TimeoutError:
        if fallback_port is None:
            raise
        logger.warning(
            "SMTP timed out on port %s; retrying with port %s",
            primary_port,
            fallback_port,
        )
        _send_on_port(fallback_port)


def _send_email(to: str, subject: str, html_content: str) -> None:
    """Dispatch to Gmail API or SMTP based on configuration."""
    global _GMAIL_DISABLED_FOR_PROCESS

    transport = get_email_transport_diagnostic()

    if transport["gmail_token_present"] and not transport["gmail_oauth_ready"]:
        logger.warning(
            "GMAIL_REFRESH_TOKEN is set but GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET are missing; "
            "skipping Gmail API and using SMTP fallback when available."
        )

    if transport["gmail_oauth_ready"] and not _GMAIL_DISABLED_FOR_PROCESS:
        try:
            _send_via_gmail_api(to, subject, html_content)
            return
        except ImportError:
            logger.warning("google packages not installed; falling back to SMTP")
        except Exception as gmail_err:
            if _is_gmail_auth_failure(gmail_err):
                _GMAIL_DISABLED_FOR_PROCESS = True
                # Evict cached service so a re-enabled token gets a fresh build.
                _GMAIL_SERVICE_CACHE.clear()
                logger.error(
                    "Gmail API auth failed (%s); disabling Gmail API for this process and falling back to SMTP. "
                    "Regenerate GMAIL_REFRESH_TOKEN via scripts/get_gmail_token.py.",
                    gmail_err,
                )
            else:
                logger.warning("Gmail API failed (%s); falling back to SMTP", gmail_err)
    if transport["smtp_host_configured"]:
        _send_via_smtp(to, subject, html_content)
    else:
        raise RuntimeError(
            "No email transport configured. Set Gmail OAuth config (GMAIL_REFRESH_TOKEN + GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET) or SMTP_HOST."
        )


async def send_email(to: str, subject: str, html_content: str) -> None:
    """Send an email without blocking the event loop."""
    try:
        loop = asyncio.get_running_loop()
        await loop.run_in_executor(None, _send_email, to, subject, html_content)
        logger.info("Email sent to %s: %s", to, subject)
    except Exception as e:
        logger.error("Failed to send email to %s: %s", to, e)
        raise


# -- Template builders ---------------------------------------------------------


async def send_verification_email(
    email: str,
    token: str,
    name: str | None = None,
    locale: str | None = None,
) -> None:
    """Send email verification link."""
    lang = _normalize_locale(locale)
    verify_url = f"{settings.FRONTEND_URL}/verify-email?token={token}"
    display_name = _safe_name(name, lang)
    title = _text(lang, "Verify your email", "Xac minh email cua ban")
    intro = _text(
        lang,
        "Click the button below to verify your email address and activate your DukiAINews account.",
        "Nhấn vào nút bên dưới để xác minh địa chỉ email của bạn và kích hoạt tài khoản DukiAINews của bạn.",
    )
    cta = _text(lang, "Verify Email", "Xác minh email")
    expiry = _text(
        lang,
        "This link expires in 24 hours. If you did not create a DukiAINews account, you can safely ignore this email.",
        "Liên kết này hết hạn sau 24 giờ. Nếu bạn không tạo tài khoản DukiAINews, bạn có thể bỏ qua email này.",
    )
    body = f"""\
<h2>{title}</h2>
<p>{_text(lang, "Hi", "Xin chào")} {display_name}, {intro}</p>
<div class="btn-wrap">
    <a href="{verify_url}" class="btn">{cta}</a>
</div>
<p class="muted">{expiry}</p>"""
    html_content = _base_template(
        body,
        preheader=_text(
            lang, "Confirm your email to get started", "Xác nhận email để bắt đầu"
        ),
        locale=lang,
    )
    subject = _text(lang, "Verify your DukiAINews email", "Xác minh email DukiAINews")
    await send_email(email, subject, html_content)


async def send_welcome_email(
    email: str,
    name: str | None = None,
    locale: str | None = None,
) -> None:
    """Welcome email for new registrations."""
    lang = _normalize_locale(locale)
    display_name = _safe_name(name, lang)
    title = _text(lang, "Welcome to DukiAINews", "Chào mừng bạn đến với DukiAINews")
    intro = _text(
        lang,
        "your AI-powered news feed is ready.",
        "Bảng tin được cá nhân hóa bởi AI của bạn đã sẵn sàng.",
    )
    features = (
        [
            "Unseen-first feed - never miss a story",
            "AI summaries - get the gist in seconds",
            "Multi-angle analysis - understand context and implications",
            "Q&A with any article - ask your own questions",
            "Source trust scores - know what to trust",
        ]
        if lang == "en"
        else [
            "Bảng tin ưu tiên bài chưa đọc - không bỏ lỡ tin quan trọng",
            "óm tắt AI - nắm ý chính trong vài giây",
            "Phân tích đa góc nhìn - hiểu bối cảnh và tác động",
            "Hỏi đáp trên mọi bài viết - đặt câu hỏi theo cách của bạn",
            "Điểm tin cậy nguồn - biết nên tin nguồn nào",
        ]
    )
    list_html = "".join(f"<li><b>{escape(item)}</b></li>" for item in features)
    cta = _text(lang, "Read Your First Article", "Đọc bài viết đầu tiên")
    tip = _text(
        lang,
        "Tip: Complete onboarding to personalize your feed with your favorite topics.",
        "Gợi ý: Hoàn tất onboarding để cá nhân hóa bảng tin theo chủ đề bạn quan tâm.",
    )
    body = f"""\
<h2>{title}</h2>
<p>{_text(lang, "Hi", "Xin chào")} {display_name}, {intro}</p>
<p>{_text(lang, "Here's what you can do right away:", "Bạn có thể bắt đầu ngay với:")}</p>
<ul>
    {list_html}
</ul>
<div class="btn-wrap">
    <a href="{settings.FRONTEND_URL}/feed" class="btn">{cta}</a>
</div>
<p class="muted">{tip}</p>"""
    html_content = _base_template(
        body,
        preheader=_text(
            lang,
            "Your AI-powered news feed is ready",
            "Bảng tin được cá nhân hóa bởi AI của bạn đã sẵn sàng",
        ),
        locale=lang,
    )
    subject = _text(
        lang,
        "Welcome to DukiAINews - your AI news feed is ready!",
        "Chào mừng đến DukiAINews - bảng tin được cá nhân hóa bởi AI của bạn đã sẵn sàng!",
    )
    await send_email(email, subject, html_content)


async def send_news_digest_email(
    email: str,
    name: str | None,
    articles: list[dict],
    locale: str | None = None,
) -> None:
    """Daily/weekly news digest - list of personalized unseen articles.

    articles: list of {"title": str, "source_name": str, "id": str, "trust_score": float}
    """
    lang = _normalize_locale(locale)
    display_name = _safe_name(name, lang)
    count = len(articles)
    no_source = _text(lang, "Unknown source", "Nguồn chưa rõ")
    items_html = ""

    for art in articles[:10]:
        title = escape(art.get("title", "Untitled"))
        source = escape(art.get("source_name", no_source))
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
<tr class="table-row">
    <td style="padding:12px 0;">
      <a href="{article_url}" class="table-title">{title}</a>
      <span class="muted">{source}</span>
      <span style="color:{trust_color}; font-size:11px; font-weight:700; margin-left:8px;">Trust {trust_pct}%</span>
    </td>
</tr>"""

    count_label = _text(
        lang,
        f"{count} unseen article{'s' if count != 1 else ''}",
        f"{count} bài viết chưa đọc",
    )
    title = _text(lang, "Your News Digest", "Bản tin tổng hợp của bạn")
    read_all = _text(lang, "Read All Stories", "Đọc tất cả")

    body = f"""\
<h2>{title}</h2>
<p>{_text(lang, "Hi", "Xin chào")} {display_name}, {_text(lang, "you have", "bạn có")} <span class="highlight">{count_label}</span> {_text(lang, "waiting for you.", "đang chờ bạn đọc.")}</p>
<table>
    {items_html}
</table>
<div class="btn-wrap">
    <a href="{settings.FRONTEND_URL}/feed" class="btn">{read_all}</a>
</div>"""
    html_content = _base_template(
        body,
        preheader=_text(
            lang, f"{count} stories curated for you", f"{count} tin được chọn cho bạn"
        ),
        locale=lang,
    )
    subject = _text(
        lang,
        f"Your DukiAINews Digest - {count} stories",
        f"Bản tin DukiAINews - {count} bài viết",
    )
    await send_email(email, subject, html_content)


async def send_feature_announcement_email(
    email: str,
    name: str | None,
    feature_title: str,
    feature_description: str,
    cta_text: str = "Try It Now",
    cta_url: str | None = None,
    locale: str | None = None,
) -> None:
    """Announce a new feature or upcoming feature to users."""
    lang = _normalize_locale(locale)
    display_name = _safe_name(name, lang)
    link = cta_url or f"{settings.FRONTEND_URL}/feed"
    title = _text(lang, "New Feature", "Tính năng mới")
    update_note = _text(
        lang,
        "This is a product update from DukiAINews. You can manage your email preferences in your profile settings.",
        "Đây là cập nhật sản phẩm từ DukiAINews. Bạn có thể quản lý email trong cài đặt hồ sơ.",
    )
    body = f"""\
<h2>{title}: {escape(feature_title)}</h2>
<p>{_text(lang, "Hi", "Xin chào")} {display_name},</p>
<p>{escape(feature_description)}</p>
<div class="btn-wrap">
    <a href="{link}" class="btn">{escape(cta_text)}</a>
</div>
<p class="muted">{update_note}</p>"""
    html_content = _base_template(
        body,
        preheader=_text(lang, f"New: {feature_title}", f"Mới: {feature_title}"),
        locale=lang,
    )
    subject = _text(
        lang,
        f"DukiAINews update - {feature_title}",
        f"Cập nhật DukiAINews - {feature_title}",
    )
    await send_email(email, subject, html_content)


async def send_usage_warning_email(
    email: str,
    name: str | None,
    usage_type: str,
    used: int,
    limit: int,
    plan: str,
    locale: str | None = None,
) -> None:
    """Warn user approaching AI usage limits."""
    lang = _normalize_locale(locale)
    display_name = _safe_name(name, lang)
    remaining = limit - used
    title = _text(
        lang,
        f"{escape(usage_type.title())} Usage Alert",
        f"Cảnh báo giới hạn {escape(usage_type.title())}",
    )
    line_1 = _text(
        lang,
        f"You have {remaining} {escape(usage_type)} requests remaining this month ({used}/{limit} used).",
        f"Bạn còn {remaining} lượt {escape(usage_type)} trong tháng nay (đã dùng {used}/{limit}).",
    )
    line_2 = _text(
        lang,
        "Upgrade your plan for higher limits and unlock more AI features.",
        "Nâng cấp gói để tăng giới hạn và mở khóa thêm tính năng AI.",
    )
    cta = _text(lang, "View Plans", "Xem các gói")
    current_plan = _text(lang, "Current plan", "Gói hiện tại")

    body = f"""\
<h2>{title}</h2>
<p>{_text(lang, "Hi", "Xin chào")} {display_name}, <span class="highlight">{line_1}</span></p>
<p>{line_2}</p>
<div class="btn-wrap">
    <a href="{settings.FRONTEND_URL}/pricing" class="btn">{cta}</a>
</div>
<p class="muted">{current_plan}: {escape(plan.title())}</p>"""
    html_content = _base_template(
        body,
        preheader=_text(
            lang,
            f"{remaining} {usage_type} requests remaining",
            f"Còn lại {remaining} lượt {usage_type}",
        ),
        locale=lang,
    )
    subject = _text(
        lang,
        f"DukiAINews - {usage_type.title()} usage alert",
        f"DukiAINews - cảnh báo giới hạn {usage_type.title()}",
    )
    await send_email(email, subject, html_content)


async def send_credits_purchase_email(
    email: str,
    name: str | None,
    credits_added: int,
    total_credits: int,
    locale: str | None = None,
) -> None:
    """Confirm credit purchase/top-up."""
    lang = _normalize_locale(locale)
    display_name = _safe_name(name, lang)
    title = _text(lang, "Credits Added", "Đã cộng thêm credits")
    line_1 = _text(
        lang,
        f"{credits_added} credits have been added to your account.",
        f"{credits_added} credits đã được cộng vào tài khoản của bạn.",
    )
    line_2 = _text(lang, "Your current balance", "Số dư hiện tại")
    line_3 = _text(
        lang,
        "Credits are used for AI summaries, Q&A, and other AI features.",
        "Credits được sử dụng cho tóm tắt AI, hỏi đáp và các tính năng AI khác.",
    )

    body = f"""\
<h2>{title}</h2>
<p>{_text(lang, "Hi", "Xin chào")} {display_name}, <span class="highlight">{line_1}</span></p>
<p>{line_2}: <b>{total_credits} credits</b></p>
<div class="btn-wrap">
    <a href="{settings.FRONTEND_URL}/feed" class="btn">{_text(lang, "Start Reading", "Bắt đầu đọc")}</a>
</div>
<p class="muted">{line_3}</p>"""
    html_content = _base_template(
        body,
        preheader=_text(
            lang,
            f"{credits_added} credits added to your account",
            f"Đã cộng {credits_added} credits vào tài khoản của bạn",
        ),
        locale=lang,
    )
    subject = _text(
        lang,
        f"{credits_added} credits added to your DukiAINews account",
        f"Đã cộng {credits_added} credits vào tài khoản DukiAINews của bạn",
    )
    await send_email(email, subject, html_content)


async def send_business_verification_email(
    email: str,
    token: str,
    name: str | None = None,
    domain: str | None = None,
    locale: str | None = None,
) -> None:
    """Send business/organization email verification for enterprise accounts."""
    lang = _normalize_locale(locale)
    verify_url = f"{settings.FRONTEND_URL}/auth/verify-business?token={token}"
    display_name = _safe_name(name, lang)
    domain_hint = f" ({escape(domain)})" if domain else ""
    title = _text(lang, "Verify Your Business Email", "Xác minh email doanh nghiệp")
    intro = _text(
        lang,
        "Click the button below to verify your business email and unlock organization features",
        "Nhấn vào nút bên dưới để xác minh email doanh nghiệp và mở khóa tính năng tổ chức",
    )
    cta = _text(lang, "Verify Business Email", "Xác minh email doanh nghiệp")
    features = (
        [
            "Organization dashboard",
            "Team credit sharing",
            "Verified business badge",
        ]
        if lang == "en"
        else [
            "Bảng điều khiển tổ chức",
            "Chia sẻ credits trong nhóm",
            "Huy hiệu đã xác minh doanh nghiệp",
        ]
    )
    feature_html = "".join(f"<li>{escape(item)}</li>" for item in features)
    expiry = _text(
        lang, "This link expires in 48 hours.", "Liên kết hết hạn sau 48 giờ."
    )

    body = f"""\
<h2>{title}</h2>
<p>{_text(lang, "Hi", "Xin chào")} {display_name}, {intro}{domain_hint}.</p>
<div class="btn-wrap">
    <a href="{verify_url}" class="btn">{cta}</a>
</div>
<p>{_text(lang, "Once verified, you'll get access to:", "Sau khi xác minh, bạn sẽ có:")}</p>
<ul>
    {feature_html}
</ul>
<p class="muted">{expiry}</p>"""
    html_content = _base_template(
        body,
        preheader=_text(
            lang,
            "Verify your business email for DukiAINews",
            "Xác minh email doanh nghiệp cho DukiAINews",
        ),
        locale=lang,
    )
    subject = _text(
        lang,
        "Verify your business email - DukiAINews",
        "Xác minh email doanh nghiệp - DukiAINews",
    )
    await send_email(email, subject, html_content)


async def send_admin_broadcast_email(
    email: str,
    name: str | None,
    subject: str,
    message_html: str,
    locale: str | None = None,
) -> None:
    """Admin broadcast - custom message to users."""
    lang = _normalize_locale(locale)
    display_name = _safe_name(name, lang)
    body = f"""\
<p>{_text(lang, "Hi", "Xin chào")} {display_name},</p>
{message_html}
<hr class="divider">
<p class="muted">{_text(lang, "This message was sent by the DukiAINews team.", "Tin nhắn này được gửi bởi đội ngũ DukiAINews.")}</p>"""
    html_content = _base_template(body, preheader=subject[:100], locale=lang)
    await send_email(email, subject, html_content)


# -- Streak & gamification emails ---------------------------------------------


_STREAK_MILESTONES = {
    3: ("3-Day Streak", "Great start - you're building a habit!", "First Streak"),
    7: ("7-Day Streak", "You're building a great habit!", "Keep It Up"),
    14: ("14-Day Streak", "Two weeks of daily reading!", "You're on Fire"),
    30: ("30-Day Streak", "A whole month of staying informed!", "Incredible"),
    50: ("50-Day Streak", "50 days of AI-powered news!", "Elite Reader"),
    100: ("100-Day Streak", "100 days - you're a true news champion!", "Legend"),
    365: ("365-Day Streak", "A full year of daily news reading!", "365-Day Champion"),
}


async def send_streak_milestone_email(
    email: str,
    name: str | None,
    streak_days: int,
    total_articles: int,
    locale: str | None = None,
) -> None:
    """Celebrate a reading streak milestone (7, 14, 30, 50, 100 days)."""
    lang = _normalize_locale(locale)
    display_name = _safe_name(name, lang)
    milestone_title, milestone_msg, badge = _STREAK_MILESTONES.get(
        streak_days,
        (f"{streak_days}-Day Streak", "Amazing consistency!", "Well Done"),
    )
    if lang == "vi":
        vi_map = {
            3: (
                "Chuỗi 3 ngày",
                "Khởi đầu tuyệt vời - bạn đang xây dựng thói quen!",
                "Bước khởi đầu",
            ),
            7: (
                "Chuỗi 7 ngày",
                "Bạn đang xây dựng thói quen rất tốt!",
                "Tiếp tục phát huy",
            ),
            14: ("Chuỗi 14 ngày", "Hai tuần đọc tin liên tục!", "Ất ấn tượng"),
            30: ("Chuỗi 30 ngày", "Một tháng cập nhật tin tức đều đặn!", "Tuyệt vời"),
            50: (
                "Chuỗi 50 ngày",
                "50 ngày đồng hành cùng DukiAINews!",
                "Người đọc xuất sắc",
            ),
            100: ("Chuỗi 100 ngày", "100 ngày - thành tích đáng nể!", "Huyền thoại"),
            365: (
                "Chuỗi 365 ngày",
                "Một năm đọc tin hàng ngày!",
                "Nhà vô địch 365 ngày",
            ),
        }
        milestone_title, milestone_msg, badge = vi_map.get(
            streak_days,
            (f"Chuỗi {streak_days} ngày", "Bạn thật bền bỉ và ấn tượng!", "Xuất sắc"),
        )

    summary_line = _text(
        lang,
        f"{streak_days}-Day Reading Streak - {total_articles} Articles Read",
        f"Chuỗi đọc {streak_days} ngày - {total_articles} bài đã đọc",
    )
    body = f"""\
<div class="section" style="text-align:center;">
    <span class="tag" style="background:#DBEAFE; color:#1D4ED8; font-size:12px;">STREAK</span>
    <h2 style="margin:12px 0 4px;">{escape(milestone_title)}</h2>
    <p style="color:#1D4ED8; font-weight:700; margin:0 0 10px;">{escape(badge)}</p>
</div>
<hr class="divider">
<p>{_text(lang, "Hi", "Xin chào")} {display_name}, {escape(milestone_msg)}</p>
<p>{_text(lang, "You've read", "Bạn đã đọc")} <span class="highlight">{total_articles} {_text(lang, "articles", "bài viết")}</span> {_text(lang, "and maintained", "và duy trì")} <span class="highlight">{streak_days}-{_text(lang, "day streak", "ngày liên tiếp")}</span>.</p>
<div class="card-mini" style="text-align:center;">
    <p style="margin:0; color:#1D4ED8; font-size:13px; font-weight:700;">{summary_line}</p>
</div>
<div class="btn-wrap">
    <a href="{settings.FRONTEND_URL}/feed" class="btn">{_text(lang, "Continue Your Streak", "Tiếp tục giữ chuỗi")}</a>
</div>
<p class="muted">{_text(lang, "Keep reading daily to unlock more milestones and achievements!", "Đọc đều mỗi ngày để mở khóa thêm cột mốc và thành tích mới!")}</p>"""
    html_content = _base_template(
        body,
        preheader=_text(
            lang,
            f"{streak_days}-day reading streak - keep going!",
            f"Chuỗi đọc {streak_days} ngày - tiếp tục bạn nhé!",
        ),
        locale=lang,
    )
    subject = _text(
        lang,
        f"{streak_days}-Day Streak - {badge} | DukiAINews",
        f"Chuỗi {streak_days} ngày - {badge} | DukiAINews",
    )
    await send_email(email, subject, html_content)


async def send_weekly_reading_report_email(
    email: str,
    name: str | None,
    articles_read: int,
    reading_minutes: int,
    top_topics: list[str],
    unseen_count: int,
    current_streak: int,
    locale: str | None = None,
) -> None:
    """Weekly reading summary - sent every Sunday."""
    lang = _normalize_locale(locale)
    display_name = _safe_name(name, lang)

    topics_html = "".join(
        f'<span class="tag" style="background:#EFF6FF; color:#1D4ED8; border-radius:6px; padding:3px 10px; margin:3px; font-size:12px; font-weight:600;">{escape(t)}</span>'
        for t in top_topics[:5]
    )

    _youre_on = _text(lang, "You're on a", "Bạn đang có")
    streak_line = (
        f"<p>{_youre_on} <span class='highlight'>{current_streak}-{_text(lang, 'day streak', 'ngày liên tiếp')}</span> - {_text(lang, 'keep it up!', 'tiếp tục nhé!')}</p>"
        if current_streak >= 2
        else ""
    )
    unseen_line = (
        f"<p>{_text(lang, 'You have', 'Bạn có')} <span class='highlight'>{unseen_count} {_text(lang, 'unseen articles', 'bài chưa đọc')}</span> {_text(lang, 'waiting.', 'đang chờ.')}</p>"
        if unseen_count > 0
        else ""
    )

    top_topics_section = (
        "<p><b>"
        + _text(
            lang, "Your top topics this week:", "Chủ đề bạn quan tâm nhất tuần này:"
        )
        + "</b></p><div style='margin:8px 0;'>"
        + topics_html
        + "</div>"
        if topics_html
        else ""
    )

    body = f"""\
<h2>{_text(lang, "Your Weekly Reading Report", "Báo cáo đọc tin hàng tuần")}</h2>
<p>{_text(lang, "Hi", "Xin chào")} {display_name}, {_text(lang, "here's how last week went on DukiAINews:", "Đây là tổng kết tuần qua của bạn trên DukiAINews:")}</p>
<table class="stats">
    <tr>
      <td>
        <div class="stat-box">
          <div class="stat-value">{articles_read}</div>
          <div class="stat-label">{_text(lang, "Articles Read", "Số bài đã đọc")}</div>
        </div>
      </td>
      <td>
        <div class="stat-box">
          <div class="stat-value">{reading_minutes}</div>
          <div class="stat-label">{_text(lang, "Minutes Reading", "Số phút đã đọc")}</div>
        </div>
      </td>
    </tr>
</table>
{streak_line}
{unseen_line}
{top_topics_section}
<div class="btn-wrap">
    <a href="{settings.FRONTEND_URL}/feed" class="btn">{_text(lang, "Read Today's Top Stories", "Đọc tin nổi bật hôm nay")}</a>
</div>
<p class="muted"><a href="{settings.FRONTEND_URL}/preferences">{_text(lang, "Manage email preferences", "Quản lý tùy chọn email")}</a></p>"""
    html_content = _base_template(
        body,
        preheader=_text(
            lang,
            f"You read {articles_read} articles last week!",
            f"Bạn đã đọc {articles_read} bài trong tuần qua!",
        ),
        locale=lang,
    )
    subject = _text(
        lang,
        "Your Weekly DukiAINews Reading Report",
        "Báo cáo đọc tin DukiAINews hàng tuần",
    )
    await send_email(email, subject, html_content)


async def send_breaking_news_alert_email(
    email: str,
    name: str | None,
    article_title: str,
    source_name: str,
    article_id: str,
    trust_score: float,
    topics: list[str] | None = None,
    locale: str | None = None,
) -> None:
    """Breaking news alert email - sent when a high-trust article is ingested."""
    lang = _normalize_locale(locale)
    display_name = _safe_name(name, lang)
    trust_pct = round(trust_score * 100)
    article_url = f"{settings.FRONTEND_URL}/article/{article_id}"

    topics_html = ""
    if topics:
        chips = "".join(
            f'<span class="tag" style="background:#FEF3C7; color:#92400E; border-radius:4px; padding:2px 8px; margin:2px; font-size:11px; font-weight:600;">{escape(t)}</span>'
            for t in topics[:4]
        )
        topics_html = f'<div style="margin:10px 0;">{chips}</div>'

    body = f"""\
<div style="display:flex; align-items:center; gap:8px; margin-bottom:12px;">
    <span class="tag" style="background:#FEE2E2; color:#B91C1C;">{_text(lang, "BREAKING", "TIN NÓNG")}</span>
    <span class="muted">{_text(lang, "From", "Từ")} {escape(source_name)}</span>
</div>
<h2 style="margin-bottom:8px;">{escape(article_title)}</h2>
{topics_html}
<p>
    <span style="color:#16A34A; font-size:12px; font-weight:700;">{trust_pct}% {_text(lang, "trust score", "độ tin cậy")}</span>
    - {_text(lang, "verified by DukiAINews AI", "được xác thực bởi DukiAINews AI")}
</p>
<div class="btn-wrap">
    <a href="{article_url}" class="btn">{_text(lang, "Read Now", "Đọc ngay")}</a>
</div>
<p class="muted">
    {_text(lang, "Hi", "Xin chào")} {display_name}, {_text(lang, "this alert matches your interests.", "thông báo này phù hợp với mọi quan tâm của bạn.")}
    <a href="{settings.FRONTEND_URL}/preferences">{_text(lang, "Manage email preferences", "Quản lý tùy chọn email")}</a>
</p>"""
    html_content = _base_template(
        body,
        preheader=_text(
            lang, f"Breaking: {article_title[:80]}", f"Tin nóng: {article_title[:80]}"
        ),
        locale=lang,
    )
    subject = _text(
        lang, f"Breaking: {article_title[:60]}", f"Tin nóng: {article_title[:60]}"
    )
    await send_email(email, subject, html_content)


async def send_reengagement_email(
    email: str,
    name: str | None,
    days_away: int,
    unseen_count: int,
    top_titles: list[str],
    locale: str | None = None,
) -> None:
    """Re-engagement email for users who haven't been active."""
    lang = _normalize_locale(locale)
    display_name = _safe_name(name, lang)
    headlines_html = "".join(f"<li>{escape(title)}</li>" for title in top_titles[:3])

    body = f"""\
<h2>{_text(lang, "We miss you", "Chúng tôi nhớ bạn")} {display_name}</h2>
<p>{_text(lang, "You haven't visited DukiAINews in", "Bạn đã không truy cập DukiAINews trong")} <b>{days_away} {_text(lang, "days", "ngày")}</b>. {_text(lang, "Here's what you missed:", "Đây là những gì bạn bỏ lỡ:")}</p>
{"<ul>" + headlines_html + "</ul>" if headlines_html else ""}
<p>{_text(lang, "And", "Và")} <span class="highlight">{unseen_count} {_text(lang, "more stories", "tin khác")}</span> {_text(lang, "are waiting in your personalized feed.", "đang chờ bạn trong bảng tin cá nhân hóa.")}</p>
<div class="btn-wrap">
    <a href="{settings.FRONTEND_URL}/feed" class="btn">{_text(lang, "Catch Up Now", "Xem ngay")}</a>
</div>
<p class="muted"><a href="{settings.FRONTEND_URL}/preferences">{_text(lang, "Manage email preferences", "Quản lý tùy chọn email")}</a></p>"""
    html_content = _base_template(
        body,
        preheader=_text(
            lang,
            f"{unseen_count} stories are waiting for you!",
            f"{unseen_count} tin đang chờ bạn!",
        ),
        locale=lang,
    )
    subject = _text(
        lang,
        f"{unseen_count} stories missed - catch up on DukiAINews",
        f"Bạn bỏ lỡ {unseen_count} tin - quay lại DukiAINews ngay",
    )
    await send_email(email, subject, html_content)
