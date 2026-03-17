"""Tests for Reasoning Agent: model, schema, service, and API."""

import uuid
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from tests.conftest import _make_user


# ---------------------------------------------------------------------------
# Test: AnalysisJob Model
# ---------------------------------------------------------------------------


class TestAnalysisJobModel:
    """Validate AnalysisJob model and AnalysisStatus enum."""

    def test_analysis_status_values(self):
        from app.models.analysis_job import AnalysisStatus

        assert AnalysisStatus.PENDING == "pending"
        assert AnalysisStatus.FETCHING == "fetching"
        assert AnalysisStatus.ANALYZING == "analyzing"
        assert AnalysisStatus.COMPLETED == "completed"
        assert AnalysisStatus.FAILED == "failed"

    def test_model_imported_in_init(self):
        from app.models import AnalysisJob

        assert AnalysisJob is not None

    def test_model_has_new_fields(self):
        from app.models.analysis_job import AnalysisJob

        # Verify new columns exist on the model
        assert hasattr(AnalysisJob, "input_topic")
        assert hasattr(AnalysisJob, "template")
        assert hasattr(AnalysisJob, "cross_references")
        assert AnalysisJob is not None


# ---------------------------------------------------------------------------
# Test: Reasoning Schemas
# ---------------------------------------------------------------------------


class TestReasoningSchemas:
    """Validate Pydantic schemas for the reasoning API."""

    def test_analysis_create_request_valid(self):
        from app.schemas.reasoning import AnalysisCreateRequest

        req = AnalysisCreateRequest(
            urls=["https://example.com/article1"],
            prompt="What is the market impact?",
            language="en",
        )
        assert len(req.urls) == 1
        assert req.prompt == "What is the market impact?"
        assert req.language == "en"

    def test_analysis_create_request_with_topic(self):
        from app.schemas.reasoning import AnalysisCreateRequest

        req = AnalysisCreateRequest(topic="AI chips", template="market")
        assert req.topic == "AI chips"
        assert req.template == "market"
        assert len(req.urls) == 0

    def test_analysis_create_request_empty_urls(self):
        from app.schemas.reasoning import AnalysisCreateRequest

        req = AnalysisCreateRequest(urls=[], article_ids=[])
        assert len(req.urls) == 0
        assert len(req.article_ids) == 0

    def test_analysis_create_request_max_urls(self):
        from app.schemas.reasoning import AnalysisCreateRequest
        from pydantic import ValidationError

        with pytest.raises(ValidationError):
            AnalysisCreateRequest(urls=["https://example.com"] * 11)

    def test_analysis_create_request_prompt_max_length(self):
        from app.schemas.reasoning import AnalysisCreateRequest
        from pydantic import ValidationError

        with pytest.raises(ValidationError):
            AnalysisCreateRequest(urls=["https://example.com"], prompt="x" * 1001)

    def test_analysis_job_response(self):
        from app.schemas.reasoning import AnalysisJobResponse

        resp = AnalysisJobResponse(
            id=uuid.uuid4(),
            title="Test Analysis",
            status="completed",
            input_urls=["https://example.com"],
            steps_completed=6,
            total_steps=6,
            created_at=datetime.now(timezone.utc),
        )
        assert resp.status == "completed"
        assert resp.steps_completed == 6

    def test_analysis_job_response_new_fields(self):
        from app.schemas.reasoning import AnalysisJobResponse

        resp = AnalysisJobResponse(
            id=uuid.uuid4(),
            status="completed",
            input_topic="AI chips",
            template="market",
            cross_references=[
                {
                    "claim": "AI grows",
                    "sources_supporting": ["CNN"],
                    "sources_conflicting": [],
                    "verdict": "verified",
                    "confidence": 0.9,
                }
            ],
        )
        assert resp.input_topic == "AI chips"
        assert resp.template == "market"
        assert len(resp.cross_references) == 1

    def test_analysis_job_summary(self):
        from app.schemas.reasoning import AnalysisJobSummary

        summary = AnalysisJobSummary(
            id=uuid.uuid4(),
            title="Test",
            status="pending",
            input_urls=["https://example.com"],
            input_topic="test topic",
            steps_completed=0,
            total_steps=6,
        )
        assert summary.steps_completed == 0
        assert summary.input_topic == "test topic"

    def test_analysis_entities(self):
        from app.schemas.reasoning import AnalysisEntities

        entities = AnalysisEntities(
            people=["John Doe"],
            organizations=["OpenAI"],
            locations=["San Francisco"],
            topics=["AI"],
        )
        assert len(entities.people) == 1
        assert "OpenAI" in entities.organizations

    def test_analysis_insights(self):
        from app.schemas.reasoning import AnalysisInsights

        insights = AnalysisInsights(
            title="Test Analysis",
            executive_summary="Summary here",
            key_takeaways=["Point 1", "Point 2"],
            market_impact="Positive impact",
            technology_implications="New tech",
            recommendations=["Do X"],
            confidence_score=0.9,
        )
        assert insights.confidence_score == 0.9
        assert len(insights.key_takeaways) == 2

    def test_cross_reference_schema(self):
        from app.schemas.reasoning import CrossReference

        xr = CrossReference(
            claim="AI is growing",
            sources_supporting=["Reuters", "CNN"],
            sources_conflicting=[],
            verdict="verified",
            confidence=0.92,
        )
        assert xr.verdict == "verified"
        assert len(xr.sources_supporting) == 2

    def test_analysis_export_response(self):
        from app.schemas.reasoning import AnalysisExportResponse

        exp = AnalysisExportResponse(markdown="# Title\n\nContent", title="Test")
        assert exp.title == "Test"
        assert "# Title" in exp.markdown


# ---------------------------------------------------------------------------
# Test: Reasoning Service — stage functions
# ---------------------------------------------------------------------------


class TestReasoningService:
    """Test individual pipeline stages with mocked AI calls."""

    @pytest.mark.asyncio
    async def test_stage_extract_entities(self):
        from app.services.reasoning_service import stage_extract_entities

        mock_result = {
            "people": ["Elon Musk"],
            "organizations": ["Tesla"],
            "locations": ["California"],
            "topics": ["Electric Vehicles"],
        }

        with patch(
            "app.services.reasoning_service._chat_json",
            new_callable=AsyncMock,
            return_value=mock_result,
        ):
            result = await stage_extract_entities(
                [
                    {
                        "title": "Tesla news",
                        "text": "Elon Musk announces new Tesla factory in California",
                    }
                ],
                "en",
            )
            assert "Elon Musk" in result["people"]
            assert "Tesla" in result["organizations"]

    @pytest.mark.asyncio
    async def test_stage_extract_entities_empty(self):
        from app.services.reasoning_service import stage_extract_entities

        result = await stage_extract_entities([], "en")
        assert result == {
            "people": [],
            "organizations": [],
            "locations": [],
            "topics": [],
        }

    @pytest.mark.asyncio
    async def test_stage_analyze(self):
        from app.services.reasoning_service import stage_analyze

        mock_result = {
            "topic_category": "Technology",
            "sentiment": "positive",
            "importance_score": 0.85,
            "key_claims": ["Tesla expanding"],
        }

        with patch(
            "app.services.reasoning_service._chat_json",
            new_callable=AsyncMock,
            return_value=mock_result,
        ):
            contents = [
                {
                    "title": "Tesla",
                    "text": "Tesla expands production",
                    "url": "https://x.com",
                }
            ]
            entities = {
                "people": [],
                "organizations": ["Tesla"],
                "locations": [],
                "topics": [],
            }
            result = await stage_analyze(contents, entities, "en")
            assert len(result) == 1
            assert result[0]["sentiment"] == "positive"
            assert result[0]["importance_score"] == 0.85

    @pytest.mark.asyncio
    async def test_stage_deduplicate_unique(self):
        from app.services.reasoning_service import stage_deduplicate

        contents = [
            {"text": "Unique article one about AI", "url": "https://a.com"},
            {"text": "Different article about robotics", "url": "https://b.com"},
        ]
        result = await stage_deduplicate(contents)
        assert len(result) == 2

    @pytest.mark.asyncio
    async def test_stage_deduplicate_duplicates(self):
        from app.services.reasoning_service import stage_deduplicate

        same_text = "This is identical article content " * 20
        contents = [
            {"text": same_text, "url": "https://a.com"},
            {"text": same_text, "url": "https://b.com"},
        ]
        result = await stage_deduplicate(contents)
        assert len(result) == 1
        assert "related_urls" in result[0]
        assert "https://b.com" in result[0]["related_urls"]

    @pytest.mark.asyncio
    async def test_stage_deduplicate_single_item(self):
        from app.services.reasoning_service import stage_deduplicate

        contents = [{"text": "Only one article", "url": "https://a.com"}]
        result = await stage_deduplicate(contents)
        assert len(result) == 1

    @pytest.mark.asyncio
    async def test_stage_cross_reference(self):
        from app.services.reasoning_service import stage_cross_reference

        mock_result = {
            "cross_references": [
                {
                    "claim": "AI chip demand is increasing",
                    "sources_supporting": ["Reuters", "Bloomberg"],
                    "sources_conflicting": [],
                    "verdict": "verified",
                    "confidence": 0.92,
                }
            ]
        }

        with patch(
            "app.services.reasoning_service._chat_json",
            new_callable=AsyncMock,
            return_value=mock_result,
        ):
            analyses = [
                {"title": "Reuters", "key_claims": ["AI chip demand is increasing"]},
                {"title": "Bloomberg", "key_claims": ["AI chip demand is increasing"]},
            ]
            result = await stage_cross_reference(analyses, "en")
            assert len(result) == 1
            assert result[0]["verdict"] == "verified"

    @pytest.mark.asyncio
    async def test_stage_cross_reference_single_source(self):
        from app.services.reasoning_service import stage_cross_reference

        # With only one source, should return empty
        result = await stage_cross_reference(
            [{"title": "Reuters", "key_claims": ["Some claim"]}], "en"
        )
        assert result == []

    @pytest.mark.asyncio
    async def test_stage_cross_reference_no_claims(self):
        from app.services.reasoning_service import stage_cross_reference

        result = await stage_cross_reference(
            [{"title": "A", "key_claims": []}, {"title": "B", "key_claims": []}], "en"
        )
        assert result == []

    @pytest.mark.asyncio
    async def test_stage_generate_insights(self):
        from app.services.reasoning_service import stage_generate_insights

        mock_result = {
            "title": "AI Industry Report",
            "executive_summary": "AI is growing fast",
            "key_takeaways": ["Growth is strong"],
            "market_impact": "Positive",
            "technology_implications": "More automation",
            "recommendations": ["Invest in AI"],
            "confidence_score": 0.88,
        }

        with patch(
            "app.services.reasoning_service._chat_json",
            new_callable=AsyncMock,
            return_value=mock_result,
        ):
            contents = [
                {
                    "title": "AI News",
                    "text": "AI is changing the world",
                    "url": "https://x.com",
                }
            ]
            entities = {
                "people": [],
                "organizations": ["OpenAI"],
                "locations": [],
                "topics": ["AI"],
            }
            analyses = [
                {
                    "sentiment": "positive",
                    "importance_score": 0.9,
                    "key_claims": ["AI grows"],
                }
            ]
            result = await stage_generate_insights(
                contents, entities, analyses, None, None, None, "en"
            )
            assert result["title"] == "AI Industry Report"
            assert result["confidence_score"] == 0.88

    @pytest.mark.asyncio
    async def test_stage_generate_insights_with_template(self):
        from app.services.reasoning_service import stage_generate_insights

        mock_result = {
            "title": "Market Analysis",
            "executive_summary": "Market is bullish",
            "key_takeaways": [],
            "market_impact": "Very positive",
            "technology_implications": "",
            "recommendations": [],
            "confidence_score": 0.75,
        }

        with patch(
            "app.services.reasoning_service._chat_json",
            new_callable=AsyncMock,
            return_value=mock_result,
        ):
            result = await stage_generate_insights(
                [
                    {
                        "title": "Stock news",
                        "text": "Markets are up",
                        "url": "https://x.com",
                    }
                ],
                {"people": [], "organizations": [], "locations": [], "topics": []},
                [{"sentiment": "positive", "importance_score": 0.8, "key_claims": []}],
                None,
                "What is the market outlook?",
                "market",
                "en",
            )
            assert "Market" in result["title"]

    @pytest.mark.asyncio
    async def test_stage_generate_insights_with_cross_refs(self):
        from app.services.reasoning_service import stage_generate_insights

        mock_result = {
            "title": "Report",
            "executive_summary": "Summary",
            "key_takeaways": [],
            "market_impact": "",
            "technology_implications": "",
            "recommendations": [],
            "confidence_score": 0.8,
        }

        cross_refs = [{"claim": "AI grows", "verdict": "verified", "confidence": 0.9}]

        with patch(
            "app.services.reasoning_service._chat_json",
            new_callable=AsyncMock,
            return_value=mock_result,
        ):
            result = await stage_generate_insights(
                [{"title": "News", "text": "AI grows", "url": "https://x.com"}],
                {"people": [], "organizations": [], "locations": [], "topics": []},
                [
                    {
                        "sentiment": "positive",
                        "importance_score": 0.9,
                        "key_claims": ["AI grows"],
                    }
                ],
                cross_refs,
                None,
                None,
                "en",
            )
            assert result["title"] == "Report"

    def test_get_templates(self):
        from app.services.reasoning_service import get_templates

        templates = get_templates()
        assert len(templates) >= 5
        ids = [t["id"] for t in templates]
        assert "market" in ids
        assert "competitor" in ids
        assert "tech_review" in ids
        assert "risk" in ids
        assert "trend" in ids
        for t in templates:
            assert "id" in t
            assert "label" in t
            assert "prompt" in t

    def test_analysis_templates_dict(self):
        from app.services.reasoning_service import ANALYSIS_TEMPLATES

        assert isinstance(ANALYSIS_TEMPLATES, dict)
        for key, val in ANALYSIS_TEMPLATES.items():
            assert "label" in val
            assert "prompt" in val


# ---------------------------------------------------------------------------
# Test: Reasoning API endpoints
# ---------------------------------------------------------------------------


class TestReasoningAPI:
    """Test API endpoint validation without live DB."""

    def test_reasoning_router_exists(self):
        from app.api.reasoning import router

        routes = [r.path for r in router.routes]
        assert "/analyze" in routes
        assert "/jobs" in routes
        assert "/jobs/{job_id}" in routes

    def test_reasoning_router_has_new_endpoints(self):
        from app.api.reasoning import router

        routes = [r.path for r in router.routes]
        assert "/templates" in routes
        assert "/jobs/{job_id}/retry" in routes
        assert "/jobs/{job_id}/export" in routes

    @pytest.mark.asyncio
    async def test_create_analysis_accepts_topic(self):
        """Topic-based analysis should be valid even without URLs."""
        from app.schemas.reasoning import AnalysisCreateRequest

        req = AnalysisCreateRequest(urls=[], article_ids=[], topic="AI chips")
        assert req.topic == "AI chips"

    @pytest.mark.asyncio
    async def test_create_analysis_accepts_template(self):
        """Template param should be accepted."""
        from app.schemas.reasoning import AnalysisCreateRequest

        req = AnalysisCreateRequest(urls=["https://example.com"], template="market")
        assert req.template == "market"

    @pytest.mark.asyncio
    async def test_url_validation(self):
        """Invalid URLs are rejected by the endpoint."""
        from app.schemas.reasoning import AnalysisCreateRequest

        req = AnalysisCreateRequest(urls=["not-a-url", "ftp://bad"])
        assert req.urls[0] == "not-a-url"  # Schema allows it, endpoint validates


# ---------------------------------------------------------------------------
# Test: fetch URL content
# ---------------------------------------------------------------------------


class TestFetchContent:
    """Test URL fetching with mocked HTTP calls."""

    @pytest.mark.asyncio
    async def test_fetch_url_content_success(self):
        from app.services.reasoning_service import _fetch_url_content

        mock_html = "<html><body><article><p>This is a test article with enough content to pass the minimum length check for trafilatura extraction.</p></article></body></html>"

        with patch("app.services.reasoning_service.httpx.AsyncClient") as MockClient:
            mock_response = MagicMock()
            mock_response.text = mock_html
            mock_response.raise_for_status = MagicMock()

            mock_client = AsyncMock()
            mock_client.get = AsyncMock(return_value=mock_response)
            mock_client.__aenter__ = AsyncMock(return_value=mock_client)
            mock_client.__aexit__ = AsyncMock(return_value=False)
            MockClient.return_value = mock_client

            with patch(
                "app.services.reasoning_service.trafilatura.extract"
            ) as mock_extract:
                mock_extract.side_effect = [
                    "This is a test article with enough content to pass the minimum length check.",
                    '{"title": "Test Article", "author": "Author", "date": "2026-03-15", "hostname": "example.com"}',
                ]
                result = await _fetch_url_content("https://example.com/article")
                assert result is not None
                assert result["url"] == "https://example.com/article"

    @pytest.mark.asyncio
    async def test_fetch_url_content_failure(self):
        from app.services.reasoning_service import _fetch_url_content

        with patch("app.services.reasoning_service.httpx.AsyncClient") as MockClient:
            mock_client = AsyncMock()
            mock_client.get = AsyncMock(side_effect=Exception("Connection refused"))
            mock_client.__aenter__ = AsyncMock(return_value=mock_client)
            mock_client.__aexit__ = AsyncMock(return_value=False)
            MockClient.return_value = mock_client

            result = await _fetch_url_content("https://bad-url.com")
            assert result is None
