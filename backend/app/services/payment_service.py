"""LemonSqueezy payment service — subscription management and webhook handling."""

import hashlib
import hmac
import logging
from typing import Optional
import httpx
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from app.config import settings
from app.models.user import User, PlanTier

logger = logging.getLogger(__name__)

LEMON_API_BASE = "https://api.lemonsqueezy.com/v1"


def _headers() -> dict:
    return {
        "Authorization": f"Bearer {settings.LEMONSQUEEZY_API_KEY}",
        "Accept": "application/vnd.api+json",
        "Content-Type": "application/vnd.api+json",
    }


def verify_webhook_signature(payload: bytes, signature: str) -> bool:
    """Verify LemonSqueezy webhook signature."""
    if not settings.LEMONSQUEEZY_WEBHOOK_SECRET:
        return False
    expected = hmac.new(
        settings.LEMONSQUEEZY_WEBHOOK_SECRET.encode(),
        payload,
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(expected, signature)


async def create_checkout(
    user: User,
    variant_id: str,
    redirect_url: Optional[str] = None,
) -> dict:
    """Create a LemonSqueezy checkout session for the given variant."""
    if not settings.LEMONSQUEEZY_API_KEY or not settings.LEMONSQUEEZY_STORE_ID:
        raise ValueError("LemonSqueezy not configured")

    data = {
        "data": {
            "type": "checkouts",
            "attributes": {
                "checkout_data": {
                    "email": user.email,
                    "name": user.name or "",
                    "custom": {"user_id": str(user.id)},
                },
                "product_options": {
                    "redirect_url": redirect_url
                    or f"{settings.FRONTEND_URL}/profile/plan",
                },
            },
            "relationships": {
                "store": {
                    "data": {"type": "stores", "id": settings.LEMONSQUEEZY_STORE_ID}
                },
                "variant": {"data": {"type": "variants", "id": variant_id}},
            },
        }
    }

    async with httpx.AsyncClient() as client:
        resp = await client.post(
            f"{LEMON_API_BASE}/checkouts",
            json=data,
            headers=_headers(),
        )
        if resp.status_code not in (200, 201):
            logger.error("LemonSqueezy checkout error: %s", resp.text)
            raise ValueError("Failed to create checkout")
        return resp.json()


async def get_subscription(subscription_id: str) -> dict:
    """Fetch subscription details from LemonSqueezy."""
    async with httpx.AsyncClient() as client:
        resp = await client.get(
            f"{LEMON_API_BASE}/subscriptions/{subscription_id}",
            headers=_headers(),
        )
        if resp.status_code != 200:
            raise ValueError("Failed to fetch subscription")
        return resp.json()


async def cancel_subscription(subscription_id: str) -> dict:
    """Cancel a LemonSqueezy subscription."""
    async with httpx.AsyncClient() as client:
        resp = await client.delete(
            f"{LEMON_API_BASE}/subscriptions/{subscription_id}",
            headers=_headers(),
        )
        if resp.status_code != 200:
            raise ValueError("Failed to cancel subscription")
        return resp.json()


def _variant_to_plan(variant_id: str) -> str:
    """Map a LemonSqueezy variant ID to our plan tier."""
    if variant_id == settings.LEMONSQUEEZY_PRO_VARIANT_ID:
        return PlanTier.PRO.value
    elif variant_id == settings.LEMONSQUEEZY_ENTERPRISE_VARIANT_ID:
        return PlanTier.ENTERPRISE.value
    return PlanTier.FREE.value


def _variant_to_credits(variant_id: str) -> int:
    """Map a LemonSqueezy variant ID to credit amount for one-time purchases."""
    mapping = {
        settings.LEMONSQUEEZY_CREDITS_SMALL_VARIANT_ID: settings.CREDIT_PACKAGE_SMALL,
        settings.LEMONSQUEEZY_CREDITS_MEDIUM_VARIANT_ID: settings.CREDIT_PACKAGE_MEDIUM,
        settings.LEMONSQUEEZY_CREDITS_LARGE_VARIANT_ID: settings.CREDIT_PACKAGE_LARGE,
    }
    return mapping.get(variant_id, 0)


async def handle_webhook_event(
    event_name: str, payload: dict, db: AsyncSession
) -> None:
    """Process a LemonSqueezy webhook event."""
    data = payload.get("data", {})
    attrs = data.get("attributes", {})

    # custom_data is always in meta for LemonSqueezy webhooks
    meta_custom = payload.get("meta", {}).get("custom_data", {}) or {}
    user_id = meta_custom.get("user_id")

    if event_name in ("subscription_created", "subscription_updated"):
        customer_id = str(attrs.get("customer_id", ""))
        subscription_id = str(data.get("id", ""))
        status = attrs.get("status", "")
        variant_id = str(attrs.get("variant_id", ""))

        # Find user by customer_id, user_id from custom data, or subscription_id
        user = None
        if user_id:
            from uuid import UUID

            result = await db.execute(select(User).where(User.id == UUID(user_id)))
            user = result.scalar_one_or_none()

        if not user and customer_id:
            result = await db.execute(
                select(User).where(User.lemon_customer_id == customer_id)
            )
            user = result.scalar_one_or_none()

        if not user:
            logger.warning("Webhook: no user found for event %s", event_name)
            return

        user.lemon_customer_id = customer_id
        user.lemon_subscription_id = subscription_id
        user.lemon_subscription_status = status

        if status == "active":
            user.plan = _variant_to_plan(variant_id)
        elif status in ("cancelled", "expired", "past_due"):
            if status == "expired":
                user.plan = PlanTier.FREE.value

        await db.flush()
        logger.info(
            "Webhook: updated user %s plan to %s (status: %s)",
            user.id,
            user.plan,
            status,
        )

    elif event_name == "subscription_cancelled":
        subscription_id = str(data.get("id", ""))
        result = await db.execute(
            select(User).where(User.lemon_subscription_id == subscription_id)
        )
        user = result.scalar_one_or_none()
        if user:
            user.lemon_subscription_status = "cancelled"
            # Keep plan active until period ends (LemonSqueezy handles grace period)
            await db.flush()

    elif event_name == "subscription_expired":
        subscription_id = str(data.get("id", ""))
        result = await db.execute(
            select(User).where(User.lemon_subscription_id == subscription_id)
        )
        user = result.scalar_one_or_none()
        if user:
            user.plan = PlanTier.FREE.value
            user.lemon_subscription_status = "expired"
            await db.flush()

    elif event_name == "order_created":
        # One-time credit package purchase
        variant_id = str(attrs.get("first_order_item", {}).get("variant_id", ""))
        if not variant_id:
            # Try alternative path
            variant_id = str(attrs.get("variant_id", ""))
        credits_amount = _variant_to_credits(variant_id)

        if credits_amount > 0:
            user = None
            if user_id:
                from uuid import UUID

                result = await db.execute(select(User).where(User.id == UUID(user_id)))
                user = result.scalar_one_or_none()

            if not user:
                customer_email = attrs.get("user_email", "")
                if customer_email:
                    result = await db.execute(
                        select(User).where(User.email == customer_email)
                    )
                    user = result.scalar_one_or_none()

            if user:
                from app.services import usage_service

                result_info = await usage_service.add_credits(user, credits_amount, db)
                logger.info(
                    "Webhook: added %d credits to user %s",
                    credits_amount,
                    user.id,
                )

                # Send purchase confirmation email
                try:
                    from app.services.email_service import send_credits_purchase_email

                    await send_credits_purchase_email(
                        email=user.email,
                        name=user.name,
                        credits_added=credits_amount,
                        total_credits=result_info["credits_balance"],
                        locale=user.locale,
                    )
                except Exception as e:
                    logger.warning(
                        "Failed to send credits purchase email to %s: %s",
                        user.email,
                        e,
                    )
