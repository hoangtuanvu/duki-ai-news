"""Tests for user-scoped source toggling behavior on shared/system sources."""

import uuid
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException

from tests.conftest import _make_user


def _make_source(*, source_user_id=None, active=True):
    source = MagicMock()
    source.id = uuid.uuid4()
    source.user_id = source_user_id
    source.url = "https://example.com"
    source.feed_url = "https://example.com/rss"
    source.name = "Example"
    source.health_score = 0.92
    source.fetch_success_rate = 0.95
    source.last_fetched_at = None
    source.error_count = 0
    source.fetch_interval_minutes = 60
    source.paywall_flag = False
    source.is_active = active
    source.created_at = datetime.now(timezone.utc)
    return source


@pytest.mark.asyncio
async def test_non_owner_can_disable_system_source_via_blocked_sources():
    from app.api.sources import update_source
    from app.schemas.source import SourceUpdate

    current_user = _make_user()
    source = _make_source(source_user_id=None, active=True)

    source_result = MagicMock()
    source_result.scalar_one_or_none = MagicMock(return_value=source)

    pref_result = MagicMock()
    pref_result.scalar_one_or_none = MagicMock(return_value=None)

    db = AsyncMock()
    db.execute = AsyncMock(side_effect=[source_result, pref_result])
    db.add = MagicMock()
    db.flush = AsyncMock()

    response = await update_source(
        source_id=str(source.id),
        body=SourceUpdate(is_active=False),
        current_user=current_user,
        db=db,
    )

    assert response.is_owner is False
    assert response.is_system is True
    assert response.is_active is False

    created_pref = db.add.call_args[0][0]
    assert source.id in (created_pref.blocked_source_ids or [])


@pytest.mark.asyncio
async def test_non_owner_can_reenable_system_source():
    from app.api.sources import update_source
    from app.schemas.source import SourceUpdate

    current_user = _make_user()
    source = _make_source(source_user_id=None, active=True)

    pref = MagicMock()
    pref.blocked_source_ids = [source.id]

    source_result = MagicMock()
    source_result.scalar_one_or_none = MagicMock(return_value=source)

    pref_result = MagicMock()
    pref_result.scalar_one_or_none = MagicMock(return_value=pref)

    db = AsyncMock()
    db.execute = AsyncMock(side_effect=[source_result, pref_result])
    db.flush = AsyncMock()

    response = await update_source(
        source_id=str(source.id),
        body=SourceUpdate(is_active=True),
        current_user=current_user,
        db=db,
    )

    assert response.is_owner is False
    assert response.is_system is True
    assert response.is_active is True
    assert pref.blocked_source_ids == []


@pytest.mark.asyncio
async def test_non_owner_cannot_edit_source_metadata():
    from app.api.sources import update_source
    from app.schemas.source import SourceUpdate

    current_user = _make_user()
    owner_id = uuid.uuid4()
    source = _make_source(source_user_id=owner_id, active=True)

    source_result = MagicMock()
    source_result.scalar_one_or_none = MagicMock(return_value=source)

    sub_result = MagicMock()
    sub_result.scalar_one_or_none = MagicMock(return_value=MagicMock())

    db = AsyncMock()
    db.execute = AsyncMock(side_effect=[source_result, sub_result])

    with pytest.raises(HTTPException) as exc_info:
        await update_source(
            source_id=str(source.id),
            body=SourceUpdate(name="Try rename"),
            current_user=current_user,
            db=db,
        )

    assert exc_info.value.status_code == 403
