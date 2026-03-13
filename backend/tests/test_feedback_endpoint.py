"""HTTP-level tests for POST /api/v1/feedback endpoint."""

import uuid
import pytest
from unittest.mock import AsyncMock, MagicMock
from fastapi.testclient import TestClient

from app.main import app
from app.api.deps import get_current_user, get_optional_user
from app.database import get_db
from app.models.user import User


def _mock_user():
    u = MagicMock(spec=User)
    u.id = uuid.uuid4()
    u.email = "test@example.com"
    u.email_verified = True
    u.plan = "free"
    return u


def _mock_db():
    db = AsyncMock()
    db.add = MagicMock()
    db.flush = AsyncMock()
    return db


class TestFeedbackEndpoint:
    """Integration tests for the feedback HTTP endpoint."""

    def _get_client(self, authenticated=True):
        mock_user = _mock_user() if authenticated else None
        mock_db = _mock_db()

        async def override_auth():
            return mock_user

        async def override_db():
            yield mock_db

        app.dependency_overrides[get_optional_user] = override_auth
        app.dependency_overrides[get_db] = override_db
        return TestClient(app, raise_server_exceptions=False), mock_db

    def test_submit_feedback_success(self):
        client, mock_db = self._get_client()
        resp = client.post(
            "/api/v1/feedback",
            json={"subject": "Bug report", "body": "Something is broken", "category": "bug"},
        )
        app.dependency_overrides.clear()
        print("Status:", resp.status_code)
        print("Body:", resp.text)
        assert resp.status_code == 200, f"Expected 200, got {resp.status_code}: {resp.text}"

    def test_submit_feedback_anonymous_success(self):
        """Anonymous users (no token) can now submit feedback — returns 200."""
        client, mock_db = self._get_client(authenticated=False)
        resp = client.post(
            "/api/v1/feedback",
            json={"subject": "Anonymous feedback", "body": "Works without login"},
        )
        app.dependency_overrides.clear()
        print("Status (anonymous):", resp.status_code)
        print("Body:", resp.text)
        assert resp.status_code == 200, f"Expected 200, got {resp.status_code}: {resp.text}"

    def test_submit_feedback_invalid_category(self):
        """Invalid category should return 422."""
        client, mock_db = self._get_client()
        resp = client.post(
            "/api/v1/feedback",
            json={"subject": "Test", "body": "Test body", "category": "invalid_category"},
        )
        app.dependency_overrides.clear()
        print("Status (bad category):", resp.status_code)
        print("Body:", resp.text)
        assert resp.status_code == 422
