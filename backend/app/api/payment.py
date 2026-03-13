"""Payment API — LemonSqueezy checkout and webhook handling."""

import json
import logging
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.ext.asyncio import AsyncSession
from app.database import get_db
from app.api.deps import get_current_user
from app.models.user import User, PlanTier
from app.config import settings
from app.services import payment_service

logger = logging.getLogger(__name__)
router = APIRouter()


@router.post("/checkout")
async def create_checkout(
    body: dict,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Create a LemonSqueezy checkout session for a credit package."""
    package = body.get("plan", body.get("package", "small"))
    redirect_url = body.get("redirect_url")

    if not settings.LEMONSQUEEZY_API_KEY:
        raise HTTPException(
            status_code=503,
            detail="Payments are not configured on this server. Set LEMONSQUEEZY_API_KEY in .env.",
        )

    variant_map = {
        "small": settings.LEMONSQUEEZY_CREDITS_SMALL_VARIANT_ID,
        "medium": settings.LEMONSQUEEZY_CREDITS_MEDIUM_VARIANT_ID,
        "large": settings.LEMONSQUEEZY_CREDITS_LARGE_VARIANT_ID,
        # Legacy plan names map to closest package
        "pro": settings.LEMONSQUEEZY_CREDITS_MEDIUM_VARIANT_ID,
        "enterprise": settings.LEMONSQUEEZY_CREDITS_LARGE_VARIANT_ID,
    }
    variant_id = variant_map.get(package)
    if not variant_id:
        raise HTTPException(
            status_code=503,
            detail=f"Variant ID for package '{package}' is not configured.",
        )

    try:
        checkout = await payment_service.create_checkout(
            current_user, variant_id, redirect_url
        )
        checkout_url = checkout["data"]["attributes"]["url"]
        return {"checkout_url": checkout_url}
    except ValueError as e:
        raise HTTPException(status_code=503, detail=str(e))


@router.post("/webhook")
async def lemon_webhook(request: Request, db: AsyncSession = Depends(get_db)):
    """Handle LemonSqueezy webhook events."""
    body = await request.body()
    signature = request.headers.get("x-signature", "")

    if settings.LEMONSQUEEZY_WEBHOOK_SECRET:
        if not payment_service.verify_webhook_signature(body, signature):
            raise HTTPException(status_code=403, detail="Invalid signature")

    try:
        payload = json.loads(body)
    except json.JSONDecodeError:
        raise HTTPException(status_code=400, detail="Invalid JSON")

    event_name = payload.get("meta", {}).get("event_name", "")
    data = payload.get("data", {})

    if event_name:
        await payment_service.handle_webhook_event(event_name, payload, db)

    return {"status": "ok"}


@router.get("/subscription")
async def get_subscription(
    current_user: User = Depends(get_current_user),
):
    """Get current user's subscription info."""
    return {
        "plan": current_user.plan or PlanTier.FREE.value,
        "subscription_id": current_user.lemon_subscription_id,
        "subscription_status": current_user.lemon_subscription_status,
        "customer_id": current_user.lemon_customer_id,
    }


@router.post("/cancel")
async def cancel_subscription(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Cancel the current subscription."""
    if not current_user.lemon_subscription_id:
        raise HTTPException(status_code=400, detail="No active subscription")

    try:
        await payment_service.cancel_subscription(current_user.lemon_subscription_id)
        current_user.lemon_subscription_status = "cancelled"
        await db.flush()
        return {"status": "cancelled"}
    except ValueError as e:
        raise HTTPException(status_code=503, detail=str(e))
