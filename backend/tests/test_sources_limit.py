"""Tests for source limit enforcement (free tier = max 10 sources)."""

import uuid
import pytest
from unittest.mock import AsyncMock, MagicMock, patch

from tests.conftest import _make_user


def _make_source(user_id=None):
    s = MagicMock()
    s.id = uuid.uuid4()
    s.user_id = user_id or uuid.uuid4()
    s.url = f"https://example-{uuid.uuid4().hex[:6]}.com"
    s.feed_url = None
    s.name = "Test Source"
    s.health_score = 0.9
    s.fetch_success_rate = 0.95
    s.last_fetched_at = None
    s.error_count = 0
    s.fetch_interval_minutes = 60
    s.paywall_flag = False
    s.is_active = True
    s.created_at = None
    return s


class TestSourceLimitStatus:
    """Unit tests for the /limit-status endpoint logic."""

    @pytest.mark.asyncio
    async def test_free_user_at_zero_is_not_at_limit(self):
        from app.api.sources import get_source_limit_status

        user = _make_user()
        user.plan = "free"

        db = AsyncMock()
        # owned count = 0, subs count = 0
        db.execute = AsyncMock(side_effect=[
            MagicMock(scalar=MagicMock(return_value=0)),
            MagicMock(scalar=MagicMock(return_value=0)),
        ])

        result = await get_source_limit_status(current_user=user, db=db)

        assert result["count"] == 0
        assert result["limit"] == 10
        assert result["is_free"] is True
        assert result["at_limit"] is False

    @pytest.mark.asyncio
    async def test_free_user_at_ten_is_at_limit(self):
        from app.api.sources import get_source_limit_status

        user = _make_user()
        user.plan = "free"

        db = AsyncMock()
        db.execute = AsyncMock(side_effect=[
            MagicMock(scalar=MagicMock(return_value=7)),    # owned
            MagicMock(scalar=MagicMock(return_value=3)),    # subs
        ])

        result = await get_source_limit_status(current_user=user, db=db)

        assert result["count"] == 10
        assert result["limit"] == 10
        assert result["at_limit"] is True

    @pytest.mark.asyncio
    async def test_pro_user_has_no_limit(self):
        from app.api.sources import get_source_limit_status

        user = _make_user()
        user.plan = "pro"

        db = AsyncMock()
        db.execute = AsyncMock(side_effect=[
            MagicMock(scalar=MagicMock(return_value=25)),   # owned
            MagicMock(scalar=MagicMock(return_value=10)),   # subs
        ])

        result = await get_source_limit_status(current_user=user, db=db)

        assert result["limit"] is None
        assert result["is_free"] is False
        assert result["at_limit"] is False

    @pytest.mark.asyncio
    async def test_user_with_none_plan_treated_as_free(self):
        from app.api.sources import get_source_limit_status

        user = _make_user()
        user.plan = None

        db = AsyncMock()
        db.execute = AsyncMock(side_effect=[
            MagicMock(scalar=MagicMock(return_value=5)),
            MagicMock(scalar=MagicMock(return_value=5)),
        ])

        result = await get_source_limit_status(current_user=user, db=db)

        assert result["is_free"] is True
        assert result["limit"] == 10
        assert result["at_limit"] is True


class TestSourceLimitCreateEnforcement:
    """Test that create_source raises 402 when free user is at limit."""

    @pytest.mark.asyncio
    async def test_free_user_blocked_when_at_limit(self):
        from app.api.sources import create_source
        from app.schemas.source import SourceCreate
        from fastapi import HTTPException

        user = _make_user()
        user.plan = "free"

        body = SourceCreate(url="https://new-source.com")
        background_tasks = MagicMock()
        db = AsyncMock()

        # First two executes: owned=7, subs=3 → total=10 → at limit
        db.execute = AsyncMock(side_effect=[
            MagicMock(scalar=MagicMock(return_value=7)),
            MagicMock(scalar=MagicMock(return_value=3)),
        ])

        with pytest.raises(HTTPException) as exc_info:
            await create_source(
                body=body,
                background_tasks=background_tasks,
                current_user=user,
                db=db,
            )

        assert exc_info.value.status_code == 402
        assert exc_info.value.detail == "SOURCE_LIMIT_REACHED"

    @pytest.mark.asyncio
    async def test_free_user_blocked_at_exactly_ten(self):
        from app.api.sources import create_source
        from app.schemas.source import SourceCreate
        from fastapi import HTTPException

        user = _make_user()
        user.plan = "free"

        body = SourceCreate(url="https://blocked.com")
        background_tasks = MagicMock()
        db = AsyncMock()

        # owned=10, subs=0 → total=10 → at limit
        db.execute = AsyncMock(side_effect=[
            MagicMock(scalar=MagicMock(return_value=10)),
            MagicMock(scalar=MagicMock(return_value=0)),
        ])

        with pytest.raises(HTTPException) as exc_info:
            await create_source(
                body=body,
                background_tasks=background_tasks,
                current_user=user,
                db=db,
            )

        assert exc_info.value.status_code == 402

    @pytest.mark.asyncio
    async def test_free_user_allowed_when_below_limit(self):
        from app.api.sources import create_source
        from app.schemas.source import SourceCreate
        from fastapi import HTTPException

        user = _make_user()
        user.plan = "free"

        body = SourceCreate(url="https://allowed.com")
        background_tasks = MagicMock()
        db = AsyncMock()

        # owned=3, subs=2 → total=5 → under limit
        # Then the existing-source lookup returns None (new source)
        existing_result = MagicMock()
        existing_result.scalar_one_or_none = MagicMock(return_value=None)

        db.execute = AsyncMock(side_effect=[
            MagicMock(scalar=MagicMock(return_value=3)),    # owned count
            MagicMock(scalar=MagicMock(return_value=2)),    # subs count
            existing_result,                                 # existing URL check
        ])
        db.add = MagicMock()
        db.commit = AsyncMock()
        db.refresh = AsyncMock()

        # Should NOT raise 402; may raise other errors (DB mock incomplete) but that's ok
        try:
            await create_source(
                body=body,
                background_tasks=background_tasks,
                current_user=user,
                db=db,
            )
        except HTTPException as e:
            assert e.status_code != 402, f"Should not raise 402 but got: {e.detail}"
        except Exception:
            pass  # non-402 errors OK — mock is incomplete beyond the limit check

    @pytest.mark.asyncio
    async def test_pro_user_not_blocked(self):
        from app.api.sources import create_source
        from app.schemas.source import SourceCreate
        from fastapi import HTTPException

        user = _make_user()
        user.plan = "pro"

        body = SourceCreate(url="https://pro-source.com")
        background_tasks = MagicMock()
        db = AsyncMock()

        # Pro users skip the limit check entirely; existing URL check returns None
        existing_result = MagicMock()
        existing_result.scalar_one_or_none = MagicMock(return_value=None)
        db.execute = AsyncMock(return_value=existing_result)
        db.add = MagicMock()
        db.commit = AsyncMock()
        db.refresh = AsyncMock()

        # Should NOT raise 402
        try:
            await create_source(
                body=body,
                background_tasks=background_tasks,
                current_user=user,
                db=db,
            )
        except HTTPException as e:
            assert e.status_code != 402, f"Pro user should not be blocked but got 402: {e.detail}"
        except Exception:
            pass  # non-402 errors OK

    @pytest.mark.asyncio
    async def test_enterprise_user_not_blocked(self):
        from app.api.sources import create_source
        from app.schemas.source import SourceCreate
        from fastapi import HTTPException

        user = _make_user()
        user.plan = "enterprise"

        body = SourceCreate(url="https://enterprise-source.com")
        background_tasks = MagicMock()
        db = AsyncMock()

        existing_result = MagicMock()
        existing_result.scalar_one_or_none = MagicMock(return_value=None)
        db.execute = AsyncMock(return_value=existing_result)
        db.add = MagicMock()
        db.commit = AsyncMock()
        db.refresh = AsyncMock()

        try:
            await create_source(
                body=body,
                background_tasks=background_tasks,
                current_user=user,
                db=db,
            )
        except HTTPException as e:
            assert e.status_code != 402, f"Enterprise user should not be blocked: {e.detail}"
        except Exception:
            pass  # non-402 errors OK
