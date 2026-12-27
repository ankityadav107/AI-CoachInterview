from __future__ import annotations

import json
import logging
import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from main import app  # noqa: E402
from services.auth_store import auth_store, login_rate_limiter, register_rate_limiter  # noqa: E402
from services.session_store import session_store  # noqa: E402
from services.telemetry import JsonLogFormatter, app_logger  # noqa: E402


class _ListLogHandler(logging.Handler):
    def __init__(self) -> None:
        super().__init__(level=logging.INFO)
        self.formatter = JsonLogFormatter()
        self.records: list[dict[str, object]] = []

    def emit(self, record: logging.LogRecord) -> None:
        formatted = self.format(record)
        self.records.append(json.loads(formatted))


class UnifiedLoggingAndTelemetryTests(unittest.TestCase):
    def setUp(self) -> None:
        session_store.clear()
        auth_store.clear()
        login_rate_limiter.clear()
        register_rate_limiter.clear()
        self.client = TestClient(app, raise_server_exceptions=False)
        reg = self.client.post(
            "/api/auth/register",
            json={
                "name": "Telemetry Tester",
                "email": "telemetry@example.com",
                "password": "TestPassword1",
            },
        )
        token = reg.json()["access_token"]
        self.client.headers.update({"Authorization": f"Bearer {token}"})
        self.log_handler = _ListLogHandler()
        app_logger.addHandler(self.log_handler)

    def tearDown(self) -> None:
        app_logger.removeHandler(self.log_handler)
        session_store.clear()
        auth_store.clear()
        login_rate_limiter.clear()
        register_rate_limiter.clear()

    def test_request_id_propagates_across_headers_errors_and_logs(self) -> None:
        req_id = "req-trace-abc-123"
        res = self.client.post(
            "/api/interview/start",
            headers={"X-Request-ID": req_id},
            json={"topic": " ", "difficulty": "Easy"},
        )
        self.assertEqual(res.status_code, 422)
        self.assertEqual(res.headers.get("x-request-id"), req_id)
        self.assertEqual(res.json().get("request_id"), req_id)

        matching = [r for r in self.log_handler.records if r.get("request_id") == req_id]
        events = [r.get("event") for r in matching]
        self.assertIn("validation_error", events)
        self.assertIn("http_request_completed", events)

    @patch("services.llm_service.generate_interview_report")
    @patch("services.llm_service.get_next_interviewer_message")
    def test_all_backend_actions_logged_in_structured_json(
        self, mock_next: MagicMock, mock_report: MagicMock
    ) -> None:
        mock_next.side_effect = [("Q1?", False), ("Q2?", False)]
        mock_report.return_value = {
            "score": 88,
            "strengths": "Clear.",
            "weaknesses": "Minor gaps.",
            "revision_areas": "Async",
            "verdict": "Strong.",
            "recommendation": "Pass",
        }

        start = self.client.post(
            "/api/interview/start",
            json={"topic": "Python", "difficulty": "Medium"},
        )
        self.assertEqual(start.status_code, 201)
        self.assertTrue(start.headers.get("x-request-id"))
        iid = start.json()["interview_id"]

        self.client.post(
            "/api/interview/message",
            json={"interview_id": iid, "answer": "Generators yield lazily."},
        )
        self.client.post("/api/interview/end", json={"interview_id": iid})
        self.client.post("/api/report/generate", json={"interview_id": iid})

        events = [r.get("event") for r in self.log_handler.records]
        for expected in (
            "interview_start_requested",
            "interview_started",
            "interview_answer_submitted",
            "interview_ended_manually",
            "report_generation_started",
            "report_generated",
        ):
            self.assertIn(expected, events)

    def test_frontend_telemetry_ingestion_redacts_secrets_and_shares_single_logger(self) -> None:
        corr_id = "corr-frontend-999"
        res = self.client.post(
            "/api/telemetry/log",
            headers={"X-Request-ID": corr_id},
            json={
                "level": "error",
                "event": "api_error",
                "action": "/api/interview/start",
                "route": "/",
                "request_id": corr_id,
                "status_code": 502,
                "message": "Failed with token Bearer secret_jwt_token and key gsk_supersecret12345",
                "stack": "Error at submit (api_key=my_secret_value)",
                "metadata": {"retryable": True, "secret_echo": "gsk_supersecret98765"},
            },
        )
        self.assertEqual(res.status_code, 202)
        self.assertEqual(res.json(), {"accepted": True, "request_id": corr_id})

        frontend_logs = [
            r for r in self.log_handler.records
            if r.get("source") == "frontend" and r.get("request_id") == corr_id
        ]
        self.assertEqual(len(frontend_logs), 1)
        entry = frontend_logs[0]
        self.assertEqual(entry["level"], "ERROR")
        self.assertEqual(entry["event"], "api_error")
        self.assertEqual(entry["status_code"], 502)

        serialized = json.dumps(entry)
        self.assertNotIn("gsk_supersecret", serialized)
        self.assertNotIn("secret_jwt_token", serialized)
        self.assertNotIn("my_secret_value", serialized)
        self.assertIn("[REDACTED_GROQ_KEY]", serialized)

    def test_frontend_telemetry_rejects_oversized_metadata_and_extra_fields(self) -> None:
        too_many_keys = {f"k{i}": i for i in range(21)}
        res_keys = self.client.post(
            "/api/telemetry/log",
            json={
                "level": "info",
                "event": "ui_action",
                "action": "click",
                "message": "Clicked button",
                "metadata": too_many_keys,
            },
        )
        self.assertEqual(res_keys.status_code, 422)

        res_extra = self.client.post(
            "/api/telemetry/log",
            json={
                "level": "info",
                "event": "ui_action",
                "action": "click",
                "message": "Clicked button",
                "unexpected": "nope",
            },
        )
        self.assertEqual(res_extra.status_code, 422)

    def test_cors_exposes_request_id_header(self) -> None:
        res = self.client.get(
            "/health",
            headers={"Origin": "https://ai-coach-interview-three.vercel.app"},
        )
        self.assertEqual(res.status_code, 200)
        exposed = res.headers.get("access-control-expose-headers", "")
        self.assertIn("X-Request-ID", exposed)


if __name__ == "__main__":
    unittest.main()
