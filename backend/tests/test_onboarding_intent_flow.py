import uuid
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from app.api import personalization as pers_module
from app.api.deps import get_current_user
from app.database import get_db
from tests.conftest import _make_user, _make_user_pref


@pytest.mark.asyncio
async def test_save_interest_and_purpose():
    user = _make_user(user_id=uuid.uuid4())
    pref = _make_user_pref(user_id=user.id)

    app = FastAPI()
    app.include_router(pers_module.router, prefix="/api/v1/personalization")

    async def mock_db():
        db = AsyncMock()
        db.commit = AsyncMock()
        yield db

    app.dependency_overrides[get_current_user] = lambda: user
    app.dependency_overrides[get_db] = mock_db

    payload = {
        "interests": ["AI", "Startup Funding", "AI"],
        "purpose": "daily_work",
        "time_budget_minutes": 5,
    }

    with patch(
        "app.services.personalization_service.get_or_create_preferences",
        AsyncMock(return_value=pref),
    ):
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            response = await client.post(
                "/api/v1/personalization/onboarding-intent",
                json=payload,
            )

    assert response.status_code == 200
    body = response.json()
    assert body["saved"] is True
    assert body["purpose"] == "daily_work"
    assert body["time_budget_minutes"] == 5
    assert body["interests"] == ["AI", "Startup Funding"]
    assert pref.topic_priorities["__onboarding_purpose_code"] == 1
    assert pref.topic_priorities["__onboarding_time_budget_bucket"] == 1


@pytest.mark.asyncio
async def test_onboarding_intent_rejects_invalid_time_budget():
    user = _make_user(user_id=uuid.uuid4())

    app = FastAPI()
    app.include_router(pers_module.router, prefix="/api/v1/personalization")

    async def mock_db():
        db = AsyncMock()
        db.commit = AsyncMock()
        yield db

    app.dependency_overrides[get_current_user] = lambda: user
    app.dependency_overrides[get_db] = mock_db

    payload = {
        "interests": ["AI"],
        "purpose": "research",
        "time_budget_minutes": 2,
    }

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.post(
            "/api/v1/personalization/onboarding-intent",
            json=payload,
        )

    assert response.status_code == 422
