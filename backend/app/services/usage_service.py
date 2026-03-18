"""Credits-based AI usage tracking and enforcement.

Each AI action costs a number of credits:
  - Summary: CREDIT_COST_SUMMARY (default 1)
  - Q&A:     CREDIT_COST_QA (default 1)
  - NewsForge: CREDIT_COST_NEWSFORGE (default 5)
  - Smart Digest: CREDIT_COST_SMART_DIGEST (default 3)

Free users receive FREE_MONTHLY_CREDITS every month (auto-refilled).
Users can purchase additional credit packages.
"""

import logging
from datetime import datetime, timezone
from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from app.config import settings
from app.models.user import User, PlanTier

logger = logging.getLogger(__name__)


def _get_credit_cost(action: str) -> int:
    """Return the credit cost for a given action type."""
    costs = {
        "summary": settings.CREDIT_COST_SUMMARY,
        "qa": settings.CREDIT_COST_QA,
        "newsforge": settings.CREDIT_COST_NEWSFORGE,
        "smart_digest": settings.CREDIT_COST_SMART_DIGEST,
    }
    return costs.get(action, 1)


def _maybe_refill_monthly(user: User) -> None:
    """Grant free monthly credits if the reset date has passed."""
    now = datetime.now(timezone.utc)
    if user.ai_usage_reset_at is None or now >= user.ai_usage_reset_at:
        # Grant free monthly credits (don't exceed the grant — don't stack)
        user.credits_balance = max(
            user.credits_balance or 0,
            settings.FREE_MONTHLY_CREDITS,
        )
        # Reset analytics counters
        user.ai_usage_count = 0
        user.qa_usage_count = 0
        # Set next reset
        if now.month == 12:
            user.ai_usage_reset_at = datetime(now.year + 1, 1, 1, tzinfo=timezone.utc)
        else:
            user.ai_usage_reset_at = datetime(
                now.year, now.month + 1, 1, tzinfo=timezone.utc
            )
        user.qa_usage_reset_at = user.ai_usage_reset_at


async def check_credits(user: User, action: str, db: AsyncSession) -> dict:
    """Check if user has enough credits for the given action.
    Returns usage info dict. Raises 429 if insufficient credits.
    """
    _maybe_refill_monthly(user)

    cost = _get_credit_cost(action)
    balance = user.credits_balance or 0

    if balance < cost:
        raise HTTPException(
            status_code=429,
            detail={
                "message": "Insufficient credits",
                "type": action,
                "credits_balance": balance,
                "credits_required": cost,
                "resets_at": user.ai_usage_reset_at.isoformat()
                if user.ai_usage_reset_at
                else None,
            },
        )

    return {
        "credits_balance": balance,
        "credits_required": cost,
        "credits_after": balance - cost,
    }


async def deduct_credits(user: User, action: str, db: AsyncSession) -> dict:
    """Deduct credits after a successful AI action."""
    cost = _get_credit_cost(action)
    user.credits_balance = max(0, (user.credits_balance or 0) - cost)

    # Also increment analytics counters for tracking
    if action == "summary":
        user.ai_usage_count = (user.ai_usage_count or 0) + 1
    elif action == "qa":
        user.qa_usage_count = (user.qa_usage_count or 0) + 1

    await db.flush()

    # Check if low-credits warning should be sent
    if (user.credits_balance or 0) <= 10:
        from app.services import notification_service

        await notification_service.create_usage_warning(user, action, db)

        # Also send warning email
        try:
            from app.services.email_service import send_usage_warning_email

            balance = user.credits_balance or 0
            await send_usage_warning_email(
                email=user.email,
                name=user.name,
                usage_type=action,
                used=cost,
                limit=balance + cost,
                plan=user.plan or "free",
                locale=user.locale,
            )
        except Exception:
            logger.warning("Failed to send usage warning email to %s", user.email)

    return {
        "credits_balance": user.credits_balance,
        "credits_deducted": cost,
    }


async def add_credits(user: User, amount: int, db: AsyncSession) -> dict:
    """Add purchased credits to user balance."""
    user.credits_balance = (user.credits_balance or 0) + amount
    await db.flush()
    return {"credits_balance": user.credits_balance, "credits_added": amount}


# ── Backwards-compatible wrappers ──
# These are called from articles.py and other existing code.


async def check_usage(user: User, db: AsyncSession) -> dict:
    """Check if user has credits for a summary."""
    return await check_credits(user, "summary", db)


async def check_qa_usage(user: User, db: AsyncSession) -> dict:
    """Check if user has credits for Q&A."""
    return await check_credits(user, "qa", db)


async def increment_usage(user: User, db: AsyncSession) -> dict:
    """Deduct credits after a summary."""
    return await deduct_credits(user, "summary", db)


async def increment_qa_usage(user: User, db: AsyncSession) -> dict:
    """Deduct credits after Q&A."""
    return await deduct_credits(user, "qa", db)


async def check_and_increment(user: User, db: AsyncSession) -> dict:
    """Legacy: check + deduct in one step."""
    await check_credits(user, "summary", db)
    return await deduct_credits(user, "summary", db)


def get_usage_info(user: User) -> dict:
    """Get current usage info."""
    return {
        "credits_balance": user.credits_balance or 0,
        "ai_used": user.ai_usage_count or 0,
        "qa_used": user.qa_usage_count or 0,
        "credit_costs": {
            "summary": settings.CREDIT_COST_SUMMARY,
            "qa": settings.CREDIT_COST_QA,
            "newsforge": settings.CREDIT_COST_NEWSFORGE,
            "smart_digest": settings.CREDIT_COST_SMART_DIGEST,
        },
        "resets_at": user.ai_usage_reset_at.isoformat()
        if user.ai_usage_reset_at
        else None,
    }
