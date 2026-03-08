"""Email service for verification and notifications."""

import logging
import smtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from app.config import settings

logger = logging.getLogger(__name__)


async def send_verification_email(
    email: str, token: str, name: str | None = None
) -> None:
    """Send email verification link."""
    verify_url = f"{settings.FRONTEND_URL}/auth/verify-email?token={token}"
    display_name = name or "there"

    html = f"""
    <div style="font-family: 'Inter', Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 40px 20px;">
        <div style="text-align: center; margin-bottom: 32px;">
            <div style="display: inline-block; background: #2563EB; border-radius: 12px; padding: 12px; margin-bottom: 12px;">
                <span style="color: white; font-size: 20px; font-weight: bold;">DN</span>
            </div>
            <h1 style="color: #1A1A1E; font-size: 24px; margin: 0;">Duki<span style="color: #2563EB;">News</span></h1>
        </div>
        <div style="background: white; border-radius: 16px; padding: 32px; border: 1px solid #E8E8E4;">
            <h2 style="color: #1A1A1E; font-size: 20px; margin: 0 0 8px;">Verify your email</h2>
            <p style="color: #4B5563; font-size: 14px; line-height: 1.6;">
                Hi {display_name}, click the button below to verify your email address and activate your DukiNews account.
            </p>
            <div style="text-align: center; margin: 24px 0;">
                <a href="{verify_url}" style="display: inline-block; background: #2563EB; color: white; text-decoration: none; padding: 12px 32px; border-radius: 12px; font-weight: 600; font-size: 14px;">
                    Verify Email
                </a>
            </div>
            <p style="color: #9CA3AF; font-size: 12px; line-height: 1.5;">
                This link expires in 24 hours. If you didn't create a DukiNews account, you can safely ignore this email.
            </p>
        </div>
    </div>
    """

    msg = MIMEMultipart("alternative")
    msg["Subject"] = "Verify your DukiNews email"
    msg["From"] = settings.SMTP_FROM
    msg["To"] = email
    msg.attach(MIMEText(html, "html"))

    try:
        with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT) as server:
            server.starttls()
            if settings.SMTP_USER and settings.SMTP_PASSWORD:
                server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
            server.send_message(msg)
        logger.info("Verification email sent to %s", email)
    except Exception as e:
        logger.error("Failed to send email to %s: %s", email, e)
        raise
