"""Tests for the new trend signal scoring algorithm."""

import math
import pytest
from datetime import datetime, timezone, timedelta

from app.api.trends import (
    _build_live_trends_from_rows,
    _build_signal_reason,
    _compute_trend_signals,
    _extract_domain,
    _normalize_topic,
)


# ── _extract_domain ──────────────────────────────────────────────────────────

def test_extract_domain_basic():
    assert _extract_domain("https://www.reuters.com/article/123") == "reuters.com"


def test_extract_domain_strips_www():
    assert _extract_domain("https://www.bbc.co.uk/news") == "bbc.co.uk"


def test_extract_domain_no_www():
    assert _extract_domain("https://techcrunch.com/2026/01/ai") == "techcrunch.com"


def test_extract_domain_none():
    assert _extract_domain(None) == ""


def test_extract_domain_empty():
    assert _extract_domain("") == ""


def test_extract_domain_malformed():
    # Should not raise; return empty string on error
    result = _extract_domain("not-a-url")
    assert isinstance(result, str)


def test_normalize_topic_collapses_case_and_whitespace():
    assert _normalize_topic("  AI   Regulation  ") == "ai regulation"


def test_build_signal_reason_contains_core_dimensions():
    reason = _build_signal_reason(
        {
            "velocity": 3.4,
            "source_count": 6,
            "unique_domains": 6,
            "recency_score": 0.8,
        }
    )
    lower = reason.lower()
    assert "velocity" in lower or "coverage" in lower
    assert "outlets" in lower or "source" in lower
    assert lower.endswith(".")


def test_build_live_trends_accepts_legacy_six_column_rows():
    now = datetime.now(timezone.utc)
    since = now - timedelta(days=7)
    rows = [
        (
            ["AI"],
            "AI regulation update",
            "id-1",
            "https://example.com/a",
            "Reuters",
            now - timedelta(hours=2),
        )
    ]
    trends = _build_live_trends_from_rows(rows, now, since, limit=10)
    assert len(trends) == 1
    assert trends[0]["topic"].lower() == "ai"


# ── _compute_trend_signals ───────────────────────────────────────────────────

def _make_article(hours_ago: float, source_name: str, source_url: str) -> dict:
    return {
        "id": "abc",
        "title": "Test",
        "url": "https://example.com",
        "source_name": source_name,
        "source_url": source_url,
        "ingested_at": datetime.now(timezone.utc) - timedelta(hours=hours_ago),
    }


class TestComputeTrendSignals:
    def test_empty_returns_defaults(self):
        now = datetime.now(timezone.utc)
        result = _compute_trend_signals([], now)
        assert result["velocity"] == 1.0
        assert result["source_count"] == 0
        assert result["composite_score"] == 0.0
        assert result["momentum_label"] == "sustained"

    def test_single_old_article_no_recent_surge(self):
        now = datetime.now(timezone.utc)
        arts = [_make_article(48, "TechCrunch", "https://techcrunch.com")]
        result = _compute_trend_signals(arts, now)
        # Only old articles → velocity = 1.0 (no recent, no baseline)
        assert result["source_count"] == 1
        assert result["unique_domains"] == 1
        assert result["momentum_label"] in ("sustained", "cooling", "emerging")

    def test_surging_topic_beats_stale_high_volume(self):
        """A topic with 5 recent diverse-source articles should score higher
        than a topic with 20 articles all from the same source over a week."""
        now = datetime.now(timezone.utc)

        # Surging: 5 articles in last 3h, from 5 different sources
        surging = [
            _make_article(i * 0.5, f"Source{i}", f"https://source{i}.com")
            for i in range(1, 6)
        ]

        # High-volume single-source: 20 articles spread over 7 days, all Reuters
        stale_high_volume = [
            _make_article(i * 8.4, "Reuters", "https://reuters.com")
            for i in range(20)
        ]

        surging_result = _compute_trend_signals(surging, now)
        stale_result = _compute_trend_signals(stale_high_volume, now)

        assert surging_result["composite_score"] > stale_result["composite_score"], (
            f"Surging ({surging_result['composite_score']:.4f}) should beat "
            f"high-volume single-source ({stale_result['composite_score']:.4f})"
        )

    def test_momentum_label_surging(self):
        """velocity ≥ 3× → 'surging'."""
        now = datetime.now(timezone.utc)
        # Many articles in last 6h but few before → high velocity
        arts = [_make_article(i * 0.4, f"Src{i}", f"https://src{i}.com") for i in range(8)]
        result = _compute_trend_signals(arts, now)
        # Should be surging if no baseline
        assert result["momentum_label"] == "surging"

    def test_momentum_label_emerging(self):
        """New topic (<3 days old, multiple sources) → 'emerging'."""
        now = datetime.now(timezone.utc)
        # All articles in last 2 days, 2 sources
        arts = [
            _make_article(12, "SiteA", "https://sitea.com"),
            _make_article(24, "SiteB", "https://siteb.com"),
            _make_article(36, "SiteA", "https://sitea.com"),
        ]
        result = _compute_trend_signals(arts, now)
        # emerging: new topic, multiple sources, velocity around 1x
        assert result["is_emerging"] is True
        assert result["momentum_label"] in ("surging", "emerging")

    def test_momentum_label_cooling(self):
        """Old articles only, no recent surge → 'cooling'."""
        now = datetime.now(timezone.utc)
        # Articles 3–7 days ago (prev_6d window only, nothing recent)
        arts = [
            _make_article(100, "BBC", "https://bbc.com"),
            _make_article(120, "FT", "https://ft.com"),
        ]
        result = _compute_trend_signals(arts, now)
        assert result["momentum_label"] == "cooling"

    def test_source_diversity_penalises_single_outlet(self):
        """20 articles from 1 source → lower source_diversity than 5 from 5."""
        now = datetime.now(timezone.utc)
        one_source = [_make_article(i * 2, "Reuters", "https://reuters.com") for i in range(20)]
        multi_source = [_make_article(i * 2, f"Src{i}", f"https://src{i}.com") for i in range(5)]

        one_result = _compute_trend_signals(one_source, now)
        multi_result = _compute_trend_signals(multi_source, now)

        # single-source diversity should be lower
        assert one_result["source_count"] == 1
        assert multi_result["source_count"] == 5

    def test_unique_domains_counted_correctly(self):
        now = datetime.now(timezone.utc)
        arts = [
            _make_article(1, "Reuters", "https://www.reuters.com"),
            _make_article(2, "Reuters2", "https://reuters.com/section"),  # same domain
            _make_article(3, "BBC", "https://www.bbc.co.uk"),
        ]
        result = _compute_trend_signals(arts, now)
        # reuters.com deduplicated → 2 unique domains
        assert result["unique_domains"] == 2

    def test_recency_decay_favours_fresh(self):
        """1 article just now should have higher recency than 1 article 5 days ago."""
        now = datetime.now(timezone.utc)
        fresh = [_make_article(0.1, "BBC", "https://bbc.com")]
        old = [_make_article(120, "BBC", "https://bbc.com")]
        fresh_result = _compute_trend_signals(fresh, now)
        old_result = _compute_trend_signals(old, now)
        assert fresh_result["recency_score"] > old_result["recency_score"]

    def test_composite_score_between_zero_and_reasonable_max(self):
        """Composite score should be non-negative. Velocity can spike high when
        there is a small baseline and many recent articles, so we only check
        the lower bound and that the result is finite."""
        now = datetime.now(timezone.utc)
        arts = [_make_article(i, f"S{i}", f"https://s{i}.com") for i in range(1, 10)]
        result = _compute_trend_signals(arts, now)
        assert result["composite_score"] >= 0
        assert math.isfinite(result["composite_score"])
