"""Tests for deleting sources that are shared across multiple users."""

import uuid
from unittest.mock import AsyncMock, MagicMock

import pytest

from tests.conftest import _make_user


@pytest.mark.asyncio
async def test_owner_delete_transfers_source_to_subscriber():
    from app.api.sources import delete_source

    current_user = _make_user()

    source = MagicMock()
    source.id = uuid.uuid4()
    source.user_id = current_user.id

    promoted_sub = MagicMock()
    promoted_sub.user_id = uuid.uuid4()

    source_result = MagicMock()
    source_result.scalar_one_or_none = MagicMock(return_value=source)

    promoted_sub_result = MagicMock()
    promoted_sub_result.scalar_one_or_none = MagicMock(return_value=promoted_sub)

    db = AsyncMock()
    db.execute = AsyncMock(side_effect=[source_result, promoted_sub_result])
    db.delete = AsyncMock()

    response = await delete_source(
        source_id=str(source.id),
        current_user=current_user,
        db=db,
    )

    assert response == {"status": "deleted"}
    assert source.user_id == promoted_sub.user_id
    db.delete.assert_awaited_once_with(promoted_sub)


@pytest.mark.asyncio
async def test_owner_delete_hard_deletes_when_no_subscribers():
    from app.api.sources import delete_source

    current_user = _make_user()

    source = MagicMock()
    source.id = uuid.uuid4()
    source.user_id = current_user.id

    source_result = MagicMock()
    source_result.scalar_one_or_none = MagicMock(return_value=source)

    no_subscriber_result = MagicMock()
    no_subscriber_result.scalar_one_or_none = MagicMock(return_value=None)

    article_ids_result = MagicMock()
    article_ids_result.all = MagicMock(return_value=[])

    db = AsyncMock()
    db.execute = AsyncMock(
        side_effect=[source_result, no_subscriber_result, article_ids_result]
    )
    db.delete = AsyncMock()

    response = await delete_source(
        source_id=str(source.id),
        current_user=current_user,
        db=db,
    )

    assert response == {"status": "deleted"}
    db.delete.assert_awaited_once_with(source)
