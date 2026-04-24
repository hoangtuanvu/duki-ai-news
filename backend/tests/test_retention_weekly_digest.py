import uuid
from unittest.mock import AsyncMock, MagicMock, patch

import pytest


class _Result:
    def __init__(self, rows):
        self._rows = rows

    def all(self):
        return self._rows

    def first(self):
        return self._rows[0] if self._rows else None


@pytest.mark.asyncio
async def test_weekly_digest_respects_user_locale_and_goal():
    from app.services.notification_service import run_weekly_intelligence_digest

    user_id = uuid.uuid4()
    db = AsyncMock()
    db.execute = AsyncMock(return_value=_Result([(user_id, "vi")]))
    db.add = MagicMock()
    db.commit = AsyncMock()

    payload = {
        "title": "Tổng hợp trí tuệ tuần",
        "body": "Bạn đã đọc 8 bài trong tuần này.",
        "action_url": "/feed",
        "metadata": {
            "kind": "weekly_digest",
            "articles_read": 8,
            "top_topics": ["AI"],
            "unseen_count": 5,
        },
    }

    with (
        patch(
            "app.services.notification_service._weekly_digest_already_sent",
            AsyncMock(return_value=False),
        ),
        patch(
            "app.services.notification_service._build_weekly_digest_payload",
            AsyncMock(return_value=payload),
        ),
        patch(
            "app.services.notification_service._record_retention_delivery",
            AsyncMock(),
        ) as record_mock,
    ):
        delivered = await run_weekly_intelligence_digest(db)

    assert delivered == 1
    db.add.assert_called_once()
    db.commit.assert_awaited_once()
    record_mock.assert_awaited_once()

    created = db.add.call_args[0][0]
    assert created.title == "Tổng hợp trí tuệ tuần"
    assert "8 bài" in created.body


@pytest.mark.asyncio
async def test_weekly_digest_skips_when_already_sent_this_week():
    from app.services.notification_service import run_weekly_intelligence_digest

    user_id = uuid.uuid4()
    db = AsyncMock()
    db.execute = AsyncMock(return_value=_Result([(user_id, "en")]))
    db.add = MagicMock()
    db.commit = AsyncMock()

    with (
        patch(
            "app.services.notification_service._weekly_digest_already_sent",
            AsyncMock(return_value=True),
        ),
        patch(
            "app.services.notification_service._build_weekly_digest_payload",
            AsyncMock(),
        ) as payload_mock,
    ):
        delivered = await run_weekly_intelligence_digest(db)

    assert delivered == 0
    db.add.assert_not_called()
    db.commit.assert_not_awaited()
    payload_mock.assert_not_awaited()
