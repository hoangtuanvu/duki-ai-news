"""AI usage tracking and limit enforcement per pricing plan."""

from datetime import datetime, timezone
from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from app.config import settings
from app.models.user import User, PlanTier


def get_plan_limit(plan: str) -> int:
    limits = {
        PlanTier.FREE.value: settings.AI_LIMIT_FREE,
        PlanTier.PRO.value: settings.AI_LIMIT_PRO,
        PlanTier.ENTERPRISE.value: settings.AI_LIMIT_ENTERPRISE,
    }
    return limits.get(plan, settings.AI_LIMIT_FREE)


def get_qa_plan_limit(plan: str) -> int:
    limits = {
        PlanTier.FREE.value: settings.QA_LIMIT_FREE,
        PlanTier.PRO.value: settings.QA_LIMIT_PRO,
        PlanTier.ENTERPRISE.value: settings.QA_LIMIT_ENTERPRISE,
    }
    return limits.get(plan, settings.QA_LIMIT_FREE)


def _maybe_reset(user: User) -> None:
    """Reset monthly counter if past the reset date."""
    now = datetime.now(timezone.utc)
    if user.ai_usage_reset_at is None or now >= user.ai_usage_reset_at:
        user.ai_usage_count = 0
        if now.month == 12:
            user.ai_usage_reset_at = datetime(now.year + 1, 1, 1, tzinfo=timezone.utc)
        else:
            user.ai_usage_reset_at = datetime(
                now.year, now.month + 1, 1, tzinfo=timezone.utc
            )


def _maybe_reset_qa(user: User) -> None:
    """Reset monthly Q&A counter if past the reset date."""
    now = datetime.now(timezone.utc)
    if user.qa_usage_reset_at is None or now >= user.qa_usage_reset_at:
        user.qa_usage_count = 0
        if now.month == 12:
            user.qa_usage_reset_at = datetime(now.year + 1, 1, 1, tzinfo=timezone.utc)
        else:
            user.qa_usage_reset_at = datetime(
                now.year, now.month + 1, 1, tzinfo=timezone.utc
            )


async def check_usage(user: User, db: AsyncSession) -> dict:
    """Check if user has remaining AI summary usage.
    Returns usage info dict. Raises 429 if limit exceeded.
    """
    _maybe_reset(user)

    plan = user.plan or PlanTier.FREE.value
    limit = get_plan_limit(plan)
    remaining = max(0, limit - (user.ai_usage_count or 0))

    if remaining <= 0:
        raise HTTPException(
            status_code=429,
            detail={
                "message": "AI usage limit reached for your plan",
                "type": "summary",
                "plan": plan,
                "limit": limit,
                "used": user.ai_usage_count,
                "resets_at": user.ai_usage_reset_at.isoformat()
                if user.ai_usage_reset_at
                else None,
            },
        )

    return {
        "plan": plan,
        "used": user.ai_usage_count or 0,
        "limit": limit,
        "remaining": remaining,
    }


async def check_qa_usage(user: User, db: AsyncSession) -> dict:
    """Check if user has remaining Q&A usage.
    Returns usage info dict. Raises 429 if limit exceeded.
    """
    _maybe_reset_qa(user)

    plan = user.plan or PlanTier.FREE.value
    limit = get_qa_plan_limit(plan)
    used = user.qa_usage_count or 0
    remaining = max(0, limit - used)

    if remaining <= 0:
        raise HTTPException(
            status_code=429,
            detail={
                "message": "Q&A usage limit reached for your plan",
                "type": "qa",
                "plan": plan,
                "limit": limit,
                "used": used,
                "resets_at": user.qa_usage_reset_at.isoformat()
                if user.qa_usage_reset_at
                else None,
            },
        )

    return {
        "plan": plan,
        "used": used,
        "limit": limit,
        "remaining": remaining,
    }


async def increment_usage(user: User, db: AsyncSession) -> dict:
    """Increment the AI summary usage counter (call AFTER a successful AI response)."""
    user.ai_usage_count = (user.ai_usage_count or 0) + 1
    await db.flush()
    plan = user.plan or PlanTier.FREE.value
    limit = get_plan_limit(plan)

    # Check if usage warning should be sent
    from app.services import notification_service
    await notification_service.create_usage_warning(user, "summary", db)

    return {
        "plan": plan,
        "used": user.ai_usage_count,
        "limit": limit,
        "remaining": max(0, limit - user.ai_usage_count),
    }


async def increment_qa_usage(user: User, db: AsyncSession) -> dict:
    """Increment the Q&A usage counter (call AFTER a successful Q&A response)."""
    user.qa_usage_count = (user.qa_usage_count or 0) + 1
    await db.flush()
    plan = user.plan or PlanTier.FREE.value
    limit = get_qa_plan_limit(plan)

    # Check if usage warning should be sent
    from app.services import notification_service
    await notification_service.create_usage_warning(user, "qa", db)

    return {
        "plan": plan,
        "used": user.qa_usage_count,
        "limit": limit,
        "remaining": max(0, limit - user.qa_usage_count),
    }


async def check_and_increment(user: User, db: AsyncSession) -> dict:
    """Legacy: check + increment in one step."""
    info = await check_usage(user, db)
    return await increment_usage(user, db)


def get_usage_info(user: User) -> dict:
    """Get current usage info without incrementing."""
    plan = user.plan or PlanTier.FREE.value
    limit = get_plan_limit(plan)
    used = user.ai_usage_count or 0
    qa_limit = get_qa_plan_limit(plan)
    qa_used = user.qa_usage_count or 0
    return {
        "plan": plan,
        "used": used,
        "limit": limit,
        "remaining": max(0, limit - used),
        "qa_used": qa_used,
        "qa_limit": qa_limit,
        "qa_remaining": max(0, qa_limit - qa_used),
        "resets_at": user.ai_usage_reset_at.isoformat()
        if user.ai_usage_reset_at
        else None,
    }
