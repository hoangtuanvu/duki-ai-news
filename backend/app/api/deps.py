"""Shared FastAPI dependencies — auth, DB, etc."""

from datetime import datetime, timezone
from typing import Optional
from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from jose import jwt, JWTError
import uuid

from app.config import settings
from app.database import get_db
from app.models.user import User

# ---------------------------------------------------------------------------
# Guest rate-limiting (Redis, per-IP, per-day)
# ---------------------------------------------------------------------------

GUEST_LIMITS = {
    "summary": 10,
    "qa": 10,
    "agent": 5,
    "newsforge": 5,
    "feedback": 5,
}


async def check_guest_limit(feature: str, request: Request) -> int:
    """Enforce a per-IP daily limit for unauthenticated feature usage.

    Returns the number of remaining uses after this one, or raises 429.
    """
    from app.services.seen_service import get_redis  # lazy import to avoid circular deps

    limit = GUEST_LIMITS.get(feature, 3)

    # Resolve client IP (support reverse-proxy X-Forwarded-For)
    forwarded = request.headers.get("X-Forwarded-For", "")
    ip = forwarded.split(",")[0].strip() if forwarded else (
        request.client.host if request.client else "unknown"
    )

    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    key = f"guest:{feature}:{ip}:{today}"

    try:
        r = await get_redis()
        count = await r.incr(key)
        if count == 1:
            await r.expire(key, 90_000)  # ~25 hours, clears overnight
        if count > limit:
            raise HTTPException(
                status_code=429,
                detail={
                    "code": "guest_limit",
                    "feature": feature,
                    "limit": limit,
                    "message": f"Guest limit of {limit} {feature} requests/day reached. Sign in for more.",
                },
            )
        return limit - count
    except HTTPException:
        raise
    except Exception:
        return limit - 1  # fail open — don't block users if Redis is unavailable

security = HTTPBearer()
optional_security = HTTPBearer(auto_error=False)


async def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: AsyncSession = Depends(get_db),
) -> User:
    """Validate Bearer JWT and return the authenticated user."""
    token = credentials.credentials
    try:
        payload = jwt.decode(
            token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM]
        )
        if payload.get("type") != "access":
            raise HTTPException(status_code=401, detail="Invalid token type")
        user_id: str = payload.get("sub")
        if not user_id:
            raise HTTPException(status_code=401, detail="Token missing subject")
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid or expired token")

    result = await db.execute(select(User).where(User.id == uuid.UUID(user_id)))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


async def get_optional_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(optional_security),
    db: AsyncSession = Depends(get_db),
) -> Optional[User]:
    """Return authenticated user if valid token present, else None."""
    if not credentials:
        return None
    try:
        payload = jwt.decode(
            credentials.credentials, settings.SECRET_KEY, algorithms=[settings.ALGORITHM]
        )
        if payload.get("type") != "access":
            return None
        user_id: str = payload.get("sub")
        if not user_id:
            return None
    except JWTError:
        return None

    result = await db.execute(select(User).where(User.id == uuid.UUID(user_id)))
    return result.scalar_one_or_none()
