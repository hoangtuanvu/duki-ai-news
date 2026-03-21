"""Shared fixtures for duki-ai-news backend tests."""

import uuid
import pytest
import pytest_asyncio
from unittest.mock import AsyncMock, MagicMock, patch
from datetime import datetime, timezone

from fastapi import FastAPI
from httpx import AsyncClient, ASGITransport


# ---------------------------------------------------------------------------
# Minimal stubs so we can import app modules without live DB / Redis
# ---------------------------------------------------------------------------

def _make_user(user_id=None):
    u = MagicMock()
    u.id = user_id or uuid.uuid4()
    u.email = "test@example.com"
    u.name = "Test User"
    u.subscription_tier = "free"
    u.ai_calls_this_month = 0
    u.ai_calls_limit = 10
    return u


def _make_user_pref(user_id=None, **kwargs):
    pref = MagicMock()
    pref.user_id = user_id or uuid.uuid4()
    pref.preferred_topics = kwargs.get("preferred_topics", [])
    pref.blocked_topics = kwargs.get("blocked_topics", [])
    pref.preferred_source_ids = kwargs.get("preferred_source_ids", [])
    pref.blocked_source_ids = kwargs.get("blocked_source_ids", [])
    pref.topic_priorities = kwargs.get("topic_priorities", {})
    pref.personalization_enabled = kwargs.get("personalization_enabled", True)
    pref.min_trust_score = kwargs.get("min_trust_score", 0.0)
    pref.interest_embedding = kwargs.get("interest_embedding", None)
    pref.embedding_sample_count = kwargs.get("embedding_sample_count", 0)
    pref.prefer_streaming = False
    pref.preferred_summary_language = kwargs.get("preferred_summary_language", "en")
    pref.font_size = kwargs.get("font_size", "medium")
    pref.content_density = kwargs.get("content_density", "comfortable")
    pref.feed_layout = kwargs.get("feed_layout", "card")
    pref.auto_mark_read_seconds = kwargs.get("auto_mark_read_seconds", 0)
    pref.summary_length_pref = kwargs.get("summary_length_pref", "standard")
    pref.highlight_keywords = kwargs.get("highlight_keywords", [])
    pref.daily_reading_goal = kwargs.get("daily_reading_goal", 0)
    # Email notification preferences
    pref.email_digest_enabled = kwargs.get("email_digest_enabled", True)
    pref.email_digest_hour = kwargs.get("email_digest_hour", 7)
    pref.email_breaking_news_enabled = kwargs.get("email_breaking_news_enabled", False)
    pref.email_streak_alerts_enabled = kwargs.get("email_streak_alerts_enabled", True)
    pref.email_weekly_report_enabled = kwargs.get("email_weekly_report_enabled", False)
    return pref


def _make_article(source_id=None, topics=None, trust_score=0.8, embedding=None):
    a = MagicMock()
    a.id = uuid.uuid4()
    a.source_id = source_id or uuid.uuid4()
    a.url = "https://example.com/article"
    a.title = "Test Article"
    a.author = "Author"
    a.published_at = datetime.now(timezone.utc)
    a.ingested_at = datetime.now(timezone.utc)
    a.topics = topics or ["AI", "Technology"]
    a.trust_score = trust_score
    a.embedding = embedding
    a.metadata_ = {"extractive_summary": "A test article."}
    a.is_paywalled = False
    a.is_deleted = False
    a.status = MagicMock()
    a.status.value = "ready"
    return a
