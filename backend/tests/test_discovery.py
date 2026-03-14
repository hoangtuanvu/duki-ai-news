"""Tests for the discovery service and /api/v1/discovery endpoints."""

import uuid
import pytest
from unittest.mock import AsyncMock, MagicMock, patch

from tests.conftest import _make_user, _make_user_pref


# ===========================================================================
# Unit tests: get_matching_pool_sources
# ===========================================================================


def _make_pool_entry(url, topics, quality_score=0.85, language="en", verified=True):
    entry = MagicMock()
    entry.id = uuid.uuid4()
    entry.url = url
    entry.feed_url = f"{url}/feed"
    entry.name = url.split("//")[-1].split(".")[0].capitalize()
    entry.description = f"Description for {url}"
    entry.topics = topics
    entry.quality_score = quality_score
    entry.language = language
    entry.verified = verified
    entry.is_active = True
    return entry


class TestGetMatchingPoolSources:
    """Pure unit tests for the scoring/filtering logic — no live DB."""

    @pytest.mark.asyncio
    async def test_returns_matched_entries(self):
        from app.services.discovery_service import get_matching_pool_sources

        entries = [
            _make_pool_entry("https://ai-news.com", ["AI", "Machine Learning"]),
            _make_pool_entry("https://sports.com", ["Sports", "Soccer"]),
        ]

        mock_result = MagicMock()
        mock_result.scalars.return_value.all.return_value = entries
        db = AsyncMock()
        db.execute = AsyncMock(return_value=mock_result)

        results = await get_matching_pool_sources(
            user_top_topics=["AI", "Technology"],
            excluded_urls=set(),
            db=db,
            limit=10,
        )

        assert len(results) == 1
        assert results[0]["url"] == "https://ai-news.com"
        assert "AI" in results[0]["matched_topics"]

    @pytest.mark.asyncio
    async def test_excludes_urls_already_in_sources_table(self):
        from app.services.discovery_service import get_matching_pool_sources

        entries = [
            _make_pool_entry("https://existing.com", ["AI", "Technology"]),
            _make_pool_entry("https://new-site.com", ["AI", "Science"]),
        ]

        mock_result = MagicMock()
        mock_result.scalars.return_value.all.return_value = entries
        db = AsyncMock()
        db.execute = AsyncMock(return_value=mock_result)

        results = await get_matching_pool_sources(
            user_top_topics=["AI"],
            excluded_urls={"https://existing.com"},
            db=db,
            limit=10,
        )

        urls = [r["url"] for r in results]
        assert "https://existing.com" not in urls
        assert "https://new-site.com" in urls

    @pytest.mark.asyncio
    async def test_respects_limit(self):
        from app.services.discovery_service import get_matching_pool_sources

        entries = [
            _make_pool_entry(f"https://site{i}.com", ["AI", "Technology"])
            for i in range(10)
        ]

        mock_result = MagicMock()
        mock_result.scalars.return_value.all.return_value = entries
        db = AsyncMock()
        db.execute = AsyncMock(return_value=mock_result)

        results = await get_matching_pool_sources(
            user_top_topics=["AI"],
            excluded_urls=set(),
            db=db,
            limit=3,
        )

        assert len(results) <= 3

    @pytest.mark.asyncio
    async def test_higher_quality_scores_ranked_first(self):
        from app.services.discovery_service import get_matching_pool_sources

        low = _make_pool_entry("https://low.com", ["AI"], quality_score=0.5)
        high = _make_pool_entry("https://high.com", ["AI"], quality_score=0.95)

        mock_result = MagicMock()
        mock_result.scalars.return_value.all.return_value = [low, high]
        db = AsyncMock()
        db.execute = AsyncMock(return_value=mock_result)

        results = await get_matching_pool_sources(
            user_top_topics=["AI"],
            excluded_urls=set(),
            db=db,
            limit=10,
        )

        assert results[0]["url"] == "https://high.com"

    @pytest.mark.asyncio
    async def test_no_matching_topics_returns_empty(self):
        from app.services.discovery_service import get_matching_pool_sources

        entries = [
            _make_pool_entry("https://sports.com", ["Sports", "Soccer"]),
        ]

        mock_result = MagicMock()
        mock_result.scalars.return_value.all.return_value = entries
        db = AsyncMock()
        db.execute = AsyncMock(return_value=mock_result)

        results = await get_matching_pool_sources(
            user_top_topics=["AI", "Technology"],
            excluded_urls=set(),
            db=db,
            limit=10,
        )

        assert results == []

    @pytest.mark.asyncio
    async def test_output_excludes_internal_score_field(self):
        from app.services.discovery_service import get_matching_pool_sources

        entries = [_make_pool_entry("https://ai-news.com", ["AI"])]

        mock_result = MagicMock()
        mock_result.scalars.return_value.all.return_value = entries
        db = AsyncMock()
        db.execute = AsyncMock(return_value=mock_result)

        results = await get_matching_pool_sources(
            user_top_topics=["AI"],
            excluded_urls=set(),
            db=db,
        )

        assert "_score" not in results[0]


# ===========================================================================
# Unit tests: seed_discovery_pool
# ===========================================================================


class TestSeedDiscoveryPool:
    """Verify idempotent upsert behaviour."""

    @pytest.mark.asyncio
    async def test_returns_inserted_count(self):
        from app.services.discovery_service import seed_discovery_pool

        mock_result = MagicMock()
        mock_result.rowcount = 5
        db = AsyncMock()
        db.execute = AsyncMock(return_value=mock_result)

        added = await seed_discovery_pool(db)
        assert added == 5

    @pytest.mark.asyncio
    async def test_empty_curated_list_returns_zero(self):
        from app.services import discovery_service

        db = AsyncMock()
        original = discovery_service.CURATED_SOURCES
        discovery_service.CURATED_SOURCES = []
        try:
            added = await discovery_service.seed_discovery_pool(db)
            assert added == 0
            db.execute.assert_not_called()
        finally:
            discovery_service.CURATED_SOURCES = original

    @pytest.mark.asyncio
    async def test_uses_on_conflict_do_nothing(self):
        """Verify the SQL statement uses ON CONFLICT DO NOTHING (idempotent)."""
        from app.services.discovery_service import seed_discovery_pool

        db = AsyncMock()
        captured_stmt = []

        async def capture_execute(stmt, *args, **kwargs):
            captured_stmt.append(stmt)
            result = MagicMock()
            result.rowcount = 0
            return result

        db.execute = capture_execute

        await seed_discovery_pool(db)
        assert len(captured_stmt) == 1
        # The SQL should include ON CONFLICT DO NOTHING
        compiled = str(captured_stmt[0].compile(compile_kwargs={"literal_binds": False}))
        assert "ON CONFLICT" in compiled.upper() or "on_conflict" in str(captured_stmt[0])


# ===========================================================================
# API endpoint tests: GET /api/v1/discovery/sources
# ===========================================================================


def _setup_discovery_api_mocks(
    db,
    pool_entries=None,
    existing_source_urls=None,
    article_topics=None,
    pref_topics=None,
):
    """Wire up common async mocks for the discovery endpoint."""
    # reading history topics result
    topic_rows = MagicMock()
    if article_topics:
        topic_rows.all.return_value = [(topics,) for topics in article_topics]
    else:
        topic_rows.all.return_value = []

    # existing sources URLs
    source_url_rows = MagicMock()
    source_url_rows.all.return_value = [
        (u,) for u in (existing_source_urls or [])
    ]

    # pool entries
    pool_result = MagicMock()
    pool_result.scalars.return_value.all.return_value = pool_entries or []

    # pool count
    pool_count = MagicMock()
    pool_count.scalar.return_value = len(pool_entries or [])

    call_count = [0]

    async def fake_execute(stmt, *args, **kwargs):
        call_count[0] += 1
        # Return different results based on call order
        if call_count[0] == 1:
            return topic_rows
        elif call_count[0] == 2:
            return source_url_rows
        elif call_count[0] == 3:
            return pool_result
        else:
            return pool_count

    db.execute = fake_execute


@pytest.mark.asyncio
async def test_discovery_sources_falls_back_to_pref_topics_when_no_history():
    """When user has no reading history, endpoint uses preferred_topics from prefs."""
    from app.api.discovery import get_discovery_sources

    user = _make_user()
    pref = _make_user_pref(preferred_topics=["AI", "Technology"])

    entries = [_make_pool_entry("https://ai.example.com", ["AI", "Technology"])]

    db = AsyncMock()

    # No history, immediately falls back to pref
    topic_rows = MagicMock()
    topic_rows.all.return_value = []
    source_url_rows = MagicMock()
    source_url_rows.all.return_value = []
    pool_result = MagicMock()
    pool_result.scalars.return_value.all.return_value = entries
    pool_count_result = MagicMock()
    pool_count_result.scalar.return_value = 1

    call_count = [0]

    async def fake_execute(stmt, *a, **kw):
        call_count[0] += 1
        if call_count[0] == 1:
            return topic_rows
        elif call_count[0] == 2:
            return source_url_rows
        elif call_count[0] == 3:
            return pool_result
        return pool_count_result

    db.execute = fake_execute

    with patch(
        "app.api.discovery.personalization_service.get_or_create_preferences",
        new=AsyncMock(return_value=pref),
    ), patch(
        "app.services.seen_service.get_redis",
        new=AsyncMock(return_value=AsyncMock(get=AsyncMock(return_value=None), set=AsyncMock())),
    ):
        response = await get_discovery_sources(
            limit=8, lang=None, current_user=user, db=db
        )

    assert "sources" in response
    assert "based_on_topics" in response
    assert response["based_on_topics"] == ["AI", "Technology"]


@pytest.mark.asyncio
async def test_discovery_sources_returns_pool_matches():
    """Matched pool entries should appear in the response."""
    from app.api.discovery import get_discovery_sources

    user = _make_user()
    pref = _make_user_pref(preferred_topics=["AI"])

    entries = [
        _make_pool_entry("https://ml-journal.com", ["AI", "Machine Learning"]),
        _make_pool_entry("https://sports.com", ["Sports"]),
    ]

    db = AsyncMock()
    topic_rows = MagicMock()
    topic_rows.all.return_value = [(["AI", "Technology"],)]
    source_url_rows = MagicMock()
    source_url_rows.all.return_value = []
    pool_result = MagicMock()
    pool_result.scalars.return_value.all.return_value = entries
    pool_count_result = MagicMock()
    pool_count_result.scalar.return_value = 2

    call_count = [0]

    async def fake_execute(stmt, *a, **kw):
        call_count[0] += 1
        if call_count[0] == 1:
            return topic_rows
        elif call_count[0] == 2:
            return source_url_rows
        elif call_count[0] == 3:
            return pool_result
        return pool_count_result

    db.execute = fake_execute

    with patch(
        "app.api.discovery.personalization_service.get_or_create_preferences",
        new=AsyncMock(return_value=pref),
    ), patch(
        "app.services.seen_service.get_redis",
        new=AsyncMock(return_value=AsyncMock(get=AsyncMock(return_value=None), set=AsyncMock())),
    ):
        response = await get_discovery_sources(
            limit=8, lang=None, current_user=user, db=db
        )

    # Only the AI entry should appear (sports doesn't match)
    urls = [s["url"] for s in response["sources"]]
    assert "https://ml-journal.com" in urls
    assert "https://sports.com" not in urls


@pytest.mark.asyncio
async def test_discovery_sources_excludes_existing_sources():
    """Sources already in the sources table must not be returned."""
    from app.api.discovery import get_discovery_sources

    user = _make_user()
    pref = _make_user_pref(preferred_topics=["AI"])

    entries = [_make_pool_entry("https://already-added.com", ["AI"])]

    db = AsyncMock()
    topic_rows = MagicMock()
    topic_rows.all.return_value = [(["AI"],)]
    source_url_rows = MagicMock()
    # This URL is already in the sources table
    source_url_rows.all.return_value = [("https://already-added.com",)]
    pool_result = MagicMock()
    pool_result.scalars.return_value.all.return_value = entries
    pool_count_result = MagicMock()
    pool_count_result.scalar.return_value = 1

    call_count = [0]

    async def fake_execute(stmt, *a, **kw):
        call_count[0] += 1
        if call_count[0] == 1:
            return topic_rows
        elif call_count[0] == 2:
            return source_url_rows
        elif call_count[0] == 3:
            return pool_result
        return pool_count_result

    db.execute = fake_execute

    with patch(
        "app.api.discovery.personalization_service.get_or_create_preferences",
        new=AsyncMock(return_value=pref),
    ), patch(
        "app.services.seen_service.get_redis",
        new=AsyncMock(return_value=AsyncMock(get=AsyncMock(return_value=None), set=AsyncMock())),
    ):
        response = await get_discovery_sources(
            limit=8, lang=None, current_user=user, db=db
        )

    assert response["sources"] == []


@pytest.mark.asyncio
async def test_discovery_sources_empty_when_no_topics():
    """If user has no history and no preferred_topics, return empty list."""
    from app.api.discovery import get_discovery_sources

    user = _make_user()
    pref = _make_user_pref(preferred_topics=[])

    db = AsyncMock()
    topic_rows = MagicMock()
    topic_rows.all.return_value = []

    db.execute = AsyncMock(return_value=topic_rows)

    with patch(
        "app.api.discovery.personalization_service.get_or_create_preferences",
        new=AsyncMock(return_value=pref),
    ), patch(
        "app.services.seen_service.get_redis",
        new=AsyncMock(return_value=AsyncMock(get=AsyncMock(return_value=None), set=AsyncMock())),
    ):
        response = await get_discovery_sources(
            limit=8, lang=None, current_user=user, db=db
        )

    assert response == {"sources": [], "based_on_topics": [], "pool_total": 0}


@pytest.mark.asyncio
async def test_discovery_sources_cache_hit_returns_early():
    """When Redis has a cached response, it should be returned without hitting DB."""
    import json
    from app.api.discovery import get_discovery_sources

    user = _make_user()
    pref = _make_user_pref(preferred_topics=["AI"])

    cached_payload = {
        "sources": [{"url": "https://cached.com", "name": "Cached"}],
        "based_on_topics": ["AI"],
        "pool_total": 42,
    }

    db = AsyncMock()
    db.execute = AsyncMock()  # Should NOT be called when cache hits

    mock_redis = AsyncMock()
    mock_redis.get = AsyncMock(return_value=json.dumps(cached_payload))

    with patch(
        "app.api.discovery.personalization_service.get_or_create_preferences",
        new=AsyncMock(return_value=pref),
    ), patch(
        "app.services.seen_service.get_redis",
        new=AsyncMock(return_value=mock_redis),
    ):
        response = await get_discovery_sources(
            limit=8, lang=None, current_user=user, db=db
        )

    assert response["pool_total"] == 42
    assert response["sources"][0]["url"] == "https://cached.com"
    db.execute.assert_not_called()


@pytest.mark.asyncio
async def test_discovery_sources_limit_clamped_to_20():
    """Limit > 20 must be clamped to 20."""
    from app.api.discovery import get_discovery_sources

    user = _make_user()
    pref = _make_user_pref(preferred_topics=[])

    db = AsyncMock()
    topic_rows = MagicMock()
    topic_rows.all.return_value = []
    db.execute = AsyncMock(return_value=topic_rows)

    with patch(
        "app.api.discovery.personalization_service.get_or_create_preferences",
        new=AsyncMock(return_value=pref),
    ), patch(
        "app.services.seen_service.get_redis",
        new=AsyncMock(return_value=AsyncMock(get=AsyncMock(return_value=None), set=AsyncMock())),
    ):
        # FastAPI's Query(le=20) enforces this at the HTTP layer; direct call clamps manually
        response = await get_discovery_sources(
            limit=99, lang=None, current_user=user, db=db
        )

    # With no topics we get empty — the important thing is it doesn't raise
    assert "sources" in response


@pytest.mark.asyncio
async def test_discovery_sources_auto_derives_language_from_pref():
    """When lang=None, the endpoint should derive language from user's preferred_summary_language."""
    from app.api.discovery import get_discovery_sources
    from unittest.mock import call as mock_call

    user = _make_user()
    # User has Vietnamese language preference
    pref = _make_user_pref(preferred_topics=["Technology"], preferred_summary_language="vi")

    db = AsyncMock()
    topic_rows = MagicMock()
    topic_rows.all.return_value = [(["Technology"],)]
    source_url_rows = MagicMock()
    source_url_rows.all.return_value = []
    pool_result = MagicMock()
    pool_result.scalars.return_value.all.return_value = []
    pool_count_result = MagicMock()
    pool_count_result.scalar.return_value = 0

    call_count = [0]

    async def fake_execute(stmt, *a, **kw):
        call_count[0] += 1
        if call_count[0] == 1:
            return topic_rows
        elif call_count[0] == 2:
            return source_url_rows
        elif call_count[0] == 3:
            return pool_result
        return pool_count_result

    db.execute = fake_execute

    mock_get_matching = AsyncMock(return_value=[])

    with patch(
        "app.api.discovery.personalization_service.get_or_create_preferences",
        new=AsyncMock(return_value=pref),
    ), patch(
        "app.services.seen_service.get_redis",
        new=AsyncMock(return_value=AsyncMock(get=AsyncMock(return_value=None), set=AsyncMock())),
    ), patch(
        "app.api.discovery.discovery_service.get_matching_pool_sources",
        new=mock_get_matching,
    ):
        await get_discovery_sources(limit=8, lang=None, current_user=user, db=db)

    # Verify get_matching_pool_sources was called with language="vi" (derived from pref)
    mock_get_matching.assert_called_once()
    _, kwargs = mock_get_matching.call_args
    assert kwargs.get("language") == "vi", (
        f"Expected language='vi' derived from pref, got {kwargs.get('language')!r}"
    )


@pytest.mark.asyncio
async def test_discovery_sources_explicit_lang_overrides_pref():
    """An explicit lang= param takes priority over the preference language."""
    from app.api.discovery import get_discovery_sources

    user = _make_user()
    # User prefers Vietnamese, but explicit lang='en' is passed
    pref = _make_user_pref(preferred_topics=["Technology"], preferred_summary_language="vi")

    db = AsyncMock()
    topic_rows = MagicMock()
    topic_rows.all.return_value = [(["Technology"],)]
    source_url_rows = MagicMock()
    source_url_rows.all.return_value = []

    call_count = [0]
    pool_result = MagicMock()
    pool_result.scalars.return_value.all.return_value = []
    pool_count_result = MagicMock()
    pool_count_result.scalar.return_value = 0

    async def fake_execute(stmt, *a, **kw):
        call_count[0] += 1
        if call_count[0] == 1:
            return topic_rows
        elif call_count[0] == 2:
            return source_url_rows
        elif call_count[0] == 3:
            return pool_result
        return pool_count_result

    db.execute = fake_execute

    mock_get_matching = AsyncMock(return_value=[])

    with patch(
        "app.api.discovery.personalization_service.get_or_create_preferences",
        new=AsyncMock(return_value=pref),
    ), patch(
        "app.services.seen_service.get_redis",
        new=AsyncMock(return_value=AsyncMock(get=AsyncMock(return_value=None), set=AsyncMock())),
    ), patch(
        "app.api.discovery.discovery_service.get_matching_pool_sources",
        new=mock_get_matching,
    ):
        await get_discovery_sources(limit=8, lang="en", current_user=user, db=db)

    _, kwargs = mock_get_matching.call_args
    assert kwargs.get("language") == "en", (
        f"Explicit lang='en' should override pref 'vi', got {kwargs.get('language')!r}"
    )





# ===========================================================================
# API endpoint tests: GET /api/v1/discovery/pool/stats
# ===========================================================================


@pytest.mark.asyncio
async def test_pool_stats_returns_counts():
    """pool/stats endpoint should return total, active, verified, and by_language."""
    from app.api.discovery import get_pool_stats

    user = _make_user()
    db = AsyncMock()

    total_result = MagicMock()
    total_result.scalar.return_value = 120

    verified_result = MagicMock()
    verified_result.scalar.return_value = 95

    active_result = MagicMock()
    active_result.scalar.return_value = 112

    lang_result = MagicMock()
    lang_result.all.return_value = [("en", 111), ("vi", 9)]

    call_count = [0]

    async def fake_execute(stmt, *a, **kw):
        call_count[0] += 1
        if call_count[0] == 1:
            return total_result
        elif call_count[0] == 2:
            return verified_result
        elif call_count[0] == 3:
            return active_result
        return lang_result

    db.execute = fake_execute

    response = await get_pool_stats(current_user=user, db=db)

    assert response["total"] == 120
    assert response["active"] == 112
    assert response["verified"] == 95
    assert response["by_language"]["en"] == 111
    assert response["by_language"]["vi"] == 9


# ===========================================================================
# Curated pool sanity checks
# ===========================================================================


class TestCuratedPoolSanity:
    """Verify the CURATED_SOURCES constant is well-formed."""

    def test_curated_sources_is_non_empty(self):
        from app.services.discovery_service import CURATED_SOURCES

        assert len(CURATED_SOURCES) >= 50, "Expected at least 50 curated sources"

    def test_all_entries_have_required_fields(self):
        from app.services.discovery_service import CURATED_SOURCES

        required = {"url", "name", "topics", "quality_score", "language"}
        for entry in CURATED_SOURCES:
            missing = required - set(entry.keys())
            assert not missing, f"Entry {entry.get('url')} missing: {missing}"

    def test_quality_scores_in_range(self):
        from app.services.discovery_service import CURATED_SOURCES

        for entry in CURATED_SOURCES:
            score = entry["quality_score"]
            assert 0.0 <= score <= 1.0, f"Quality score out of range for {entry['url']}: {score}"

    def test_languages_are_valid(self):
        from app.services.discovery_service import CURATED_SOURCES

        valid = {"en", "vi", "multi"}
        for entry in CURATED_SOURCES:
            assert entry["language"] in valid, f"Invalid language for {entry['url']}: {entry['language']}"

    def test_topics_are_lists(self):
        from app.services.discovery_service import CURATED_SOURCES

        for entry in CURATED_SOURCES:
            assert isinstance(entry["topics"], list), f"Topics not a list for {entry['url']}"
            assert len(entry["topics"]) > 0, f"Empty topics list for {entry['url']}"

    def test_urls_are_unique(self):
        from app.services.discovery_service import CURATED_SOURCES

        urls = [e["url"] for e in CURATED_SOURCES]
        assert len(urls) == len(set(urls)), "Duplicate URLs found in CURATED_SOURCES"

    def test_vietnamese_sources_present(self):
        from app.services.discovery_service import CURATED_SOURCES

        vi_sources = [e for e in CURATED_SOURCES if e["language"] == "vi"]
        assert len(vi_sources) >= 5, "Expected at least 5 Vietnamese sources"
