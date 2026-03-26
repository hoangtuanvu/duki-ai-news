"""Referral system API — PLG viral growth loops.

Design intent
-------------
* A referral code is *reusable*: any number of NEW users can redeem the same
  code.  Each redemption awards both the referrer and the new user credits.
* A user can only be referred ONCE (``referred_by_id`` guard).
* Self-referral is blocked (code owner check + id check).
* Account-age guard prevents rapid fake-account farming.
"""

import secrets
import string
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, field_validator
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from app.api.deps import get_current_user
from app.database import get_db
from app.models.user import User

router = APIRouter()

REFERRAL_BONUS_CREDITS = 50  # Credits awarded to both referrer and new user
REFERRAL_CODE_LENGTH = 8
MIN_ACCOUNT_AGE_SECONDS = 300  # 5 min — prevents immediate fake-account farming
_CODE_ALPHABET = string.ascii_uppercase + string.digits


class RedeemRequest(BaseModel):
    code: str

    @field_validator("code")
    @classmethod
    def validate_code(cls, v: str) -> str:
        v = v.strip().upper()
        if not v:
            raise ValueError("Referral code is required")
        if len(v) > 20:
            raise ValueError("Invalid referral code")
        return v


def _generate_referral_code() -> str:
    """Generate an 8-character uppercase alphanumeric referral code."""
    return "".join(secrets.choice(_CODE_ALPHABET) for _ in range(REFERRAL_CODE_LENGTH))


async def _ensure_referral_code(user: User, db: AsyncSession) -> str:
    """Lazily generate a referral code for a user who doesn't have one yet."""
    if not user.referral_code:
        for _ in range(10):
            code = _generate_referral_code()
            existing = (
                await db.execute(select(User).where(User.referral_code == code))
            ).scalar_one_or_none()
            if not existing:
                break
        else:
            raise HTTPException(
                status_code=500, detail="Could not generate referral code"
            )
        user.referral_code = code
        await db.flush()
    return user.referral_code


@router.get("/my-code")
async def get_my_referral_code(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get (or generate) the current user's referral code and stats."""
    code = await _ensure_referral_code(current_user, db)
    await db.commit()
    return {
        "referral_code": code,
        "referral_count": current_user.referral_count or 0,
        "bonus_per_referral": REFERRAL_BONUS_CREDITS,
    }


@router.post("/redeem")
async def redeem_referral_code(
    body: RedeemRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Redeem a referral code for the current user.
    Awards bonus credits to both the referrer and the new user.
    Can only be used once and cannot be self-applied.
    """
    code = body.code  # already stripped + uppercased by validator

    # Already redeemed
    if current_user.referred_by_id:
        raise HTTPException(status_code=400, detail="already_referred")

    # Anti-farming guard: account must be at least MIN_ACCOUNT_AGE_SECONDS old
    if current_user.created_at is not None:
        created = current_user.created_at
        if created.tzinfo is None:
            created = created.replace(tzinfo=timezone.utc)
        age_seconds = (datetime.now(timezone.utc) - created).total_seconds()
        if age_seconds < MIN_ACCOUNT_AGE_SECONDS:
            raise HTTPException(status_code=400, detail="account_too_new")

    # Prevent self-referral (check before DB query)
    if current_user.referral_code and current_user.referral_code == code:
        raise HTTPException(status_code=400, detail="self_referral")

    # Find referrer
    referrer = (
        await db.execute(select(User).where(User.referral_code == code))
    ).scalar_one_or_none()
    if not referrer:
        raise HTTPException(status_code=404, detail="invalid_code")

    if referrer.id == current_user.id:
        raise HTTPException(status_code=400, detail="self_referral")

    # Apply referral: link users + award credits to both parties
    current_user.referred_by_id = referrer.id
    current_user.credits_balance = (
        current_user.credits_balance or 0
    ) + REFERRAL_BONUS_CREDITS
    referrer.referral_count = (referrer.referral_count or 0) + 1
    referrer.credits_balance = (referrer.credits_balance or 0) + REFERRAL_BONUS_CREDITS

    await db.commit()

    return {
        "status": "ok",
        "bonus_credits": REFERRAL_BONUS_CREDITS,
        "new_balance": current_user.credits_balance,
        "referrer_name": referrer.name or "Your friend",
    }
