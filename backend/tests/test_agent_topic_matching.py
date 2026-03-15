"""Tests for improved agent topic matching — validates the fix for the
'related articles wrong' bug where naive substring matching on short topic
keywords like 'AI' would match unrelated articles (email, available, etc.)."""

import pytest
from app.services.agent_service import _keyword_matches_topic


class _FakeArticle:
    """Lightweight stand-in for Article that avoids SQLAlchemy instrumentation."""
    def __init__(self, title: str, topics=None):
        self.title = title
        self.topics = topics


def _make(title: str, topics=None):
    return _FakeArticle(title, topics)


class TestKeywordMatchesTopic:
    """_keyword_matches_topic should use word-boundary matching for short terms."""

    # ──────────────────────────────────────────────────────────────────
    # Short topic: "AI"  — must NOT match words that contain 'ai' as substring
    # ──────────────────────────────────────────────────────────────────

    def test_ai_no_match_email(self):
        assert not _keyword_matches_topic("AI", _make("How to set up your email account"))

    def test_ai_no_match_available(self):
        assert not _keyword_matches_topic("AI", _make("Available now: the new iPhone 16"))

    def test_ai_no_match_paid(self):
        assert not _keyword_matches_topic("AI", _make("Paid subscriptions surpass 100 million"))

    def test_ai_no_match_detailed(self):
        assert not _keyword_matches_topic("AI", _make("Detailed analysis of market trends"))

    def test_ai_no_match_rain(self):
        assert not _keyword_matches_topic("AI", _make("Rainfall hits record levels in Southeast Asia"))

    def test_ai_no_match_claim(self):
        assert not _keyword_matches_topic("AI", _make("Company claims record revenue this quarter"))

    # ── True positives: should match "AI" ─────────────────────────────

    def test_ai_matches_title_exact(self):
        assert _keyword_matches_topic("AI", _make("OpenAI releases new AI model"))

    def test_ai_matches_title_start(self):
        assert _keyword_matches_topic("AI", _make("AI regulation: 23 companies face deadlines"))

    def test_ai_matches_eu_ai_act(self):
        assert _keyword_matches_topic("AI", _make("EU AI Act enforcement begins"))

    def test_ai_matches_via_topics_list(self):
        assert _keyword_matches_topic("AI", _make("Nvidia Q1 earnings beat", topics=["AI", "Finance"]))

    def test_ai_matches_lowercase_topic(self):
        assert _keyword_matches_topic("ai", _make("OpenAI releases new AI model"))

    # ──────────────────────────────────────────────────────────────────
    # Longer topic: "technology"  — substring matching is fine
    # ──────────────────────────────────────────────────────────────────

    def test_technology_matches_substring(self):
        assert _keyword_matches_topic("technology", _make("Technology sector faces headwinds"))

    def test_technology_no_match_unrelated(self):
        assert not _keyword_matches_topic("technology", _make("Bitcoin price drops 10%"))

    # ──────────────────────────────────────────────────────────────────
    # Short topics: "UK", "US", "ML"
    # ──────────────────────────────────────────────────────────────────

    def test_uk_no_match_in_bulk(self):
        assert not _keyword_matches_topic("UK", _make("Bulk sales drive retail boom"))

    def test_uk_matches_title(self):
        assert _keyword_matches_topic("UK", _make("UK government announces new AI plan"))

    def test_us_no_match_thus(self):
        assert not _keyword_matches_topic("US", _make("Thus far companies have avoided losses"))

    def test_us_matches_title(self):
        assert _keyword_matches_topic("US", _make("US Senate passes AI bill"))
