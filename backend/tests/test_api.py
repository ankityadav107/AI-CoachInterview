from __future__ import annotations

import os
import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch
from uuid import uuid4

import groq
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from main import app  # noqa: E402
from services import llm_service  # noqa: E402
from services.auth_store import auth_store, login_rate_limiter, register_rate_limiter  # noqa: E402
from services.session_store import session_store  # noqa: E402


class InterviewCoachBackendTests(unittest.TestCase):
    def setUp(self) -> None:
        session_store.clear()
        auth_store.clear()
        login_rate_limiter.clear()
        register_rate_limiter.clear()
        self.client = TestClient(app, raise_server_exceptions=False)
        reg = self.client.post(
            "/api/auth/register",
            json={
                "name": "Test Candidate",
                "email": "candidate@example.com",
                "password": "TestPassword1",
            },
        )
        token = reg.json()["access_token"]
        self.client.headers.update({"Authorization": f"Bearer {token}"})

    def tearDown(self) -> None:
        session_store.clear()
        auth_store.clear()
        login_rate_limiter.clear()
        register_rate_limiter.clear()

    def test_health_endpoint(self) -> None:
        res = self.client.get("/health")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), {"status": "ok"})

    @patch("services.llm_service.get_next_interviewer_message")
    def test_start_interview_and_first_question(self, mock_next: MagicMock) -> None:
        mock_next.return_value = ("What is the Python GIL and how does it affect threading?", False)

        res = self.client.post(
            "/api/interview/start",
            json={"topic": "  Python  ", "difficulty": "Medium"},
        )
        self.assertEqual(res.status_code, 201)
        data = res.json()
        self.assertEqual(data["topic"], "Python")
        self.assertEqual(data["difficulty"], "Medium")
        self.assertEqual(data["status"], "active")
        self.assertEqual(data["question_count"], 1)
        self.assertEqual(
            data["message"],
            "What is the Python GIL and how does it affect threading?",
        )
        mock_next.assert_called_once_with("Python", "Medium", [])

    @patch("services.llm_service.get_next_interviewer_message")
    def test_submit_answer_preserves_history(self, mock_next: MagicMock) -> None:
        mock_next.side_effect = [
            ("Question 1?", False),
            ("Good answer. Question 2?", False),
        ]

        start_res = self.client.post(
            "/api/interview/start",
            json={"topic": "React", "difficulty": "Easy"},
        )
        interview_id = start_res.json()["interview_id"]

        msg_res = self.client.post(
            "/api/interview/message",
            json={"interview_id": interview_id, "answer": "Hooks let function components manage state."},
        )
        self.assertEqual(msg_res.status_code, 200)
        body = msg_res.json()
        self.assertEqual(body["message"], "Good answer. Question 2?")
        self.assertFalse(body["is_complete"])
        self.assertEqual(body["status"], "active")
        self.assertEqual(body["question_count"], 2)

        # Verify authoritative server-side history
        state_res = self.client.get(f"/api/interview/{interview_id}")
        self.assertEqual(state_res.status_code, 200)
        messages = state_res.json()["messages"]
        self.assertEqual(
            messages,
            [
                {"role": "assistant", "content": "Question 1?"},
                {"role": "user", "content": "Hooks let function components manage state."},
                {"role": "assistant", "content": "Good answer. Question 2?"},
            ],
        )

    @patch("services.llm_service.get_next_interviewer_message")
    def test_natural_interview_completion(self, mock_next: MagicMock) -> None:
        mock_next.side_effect = [
            ("Explain CAP theorem.", False),
            ("Great summary, we are done here.", True),
        ]

        start_res = self.client.post(
            "/api/interview/start",
            json={"topic": "Distributed Systems", "difficulty": "Hard"},
        )
        interview_id = start_res.json()["interview_id"]

        msg_res = self.client.post(
            "/api/interview/message",
            json={"interview_id": interview_id, "answer": "CAP balances consistency, availability, partition tolerance."},
        )
        self.assertEqual(msg_res.status_code, 200)
        self.assertTrue(msg_res.json()["is_complete"])
        self.assertEqual(msg_res.json()["status"], "completed")

        # Subsequent answers must be rejected
        follow_up = self.client.post(
            "/api/interview/message",
            json={"interview_id": interview_id, "answer": "One more thought"},
        )
        self.assertEqual(follow_up.status_code, 409)

    @patch("services.llm_service.get_next_interviewer_message")
    def test_manual_interview_completion(self, mock_next: MagicMock) -> None:
        mock_next.return_value = ("What is an index in PostgreSQL?", False)

        start_res = self.client.post(
            "/api/interview/start",
            json={"topic": "PostgreSQL", "difficulty": "Medium"},
        )
        interview_id = start_res.json()["interview_id"]

        end_res = self.client.post(
            "/api/interview/end",
            json={"interview_id": interview_id},
        )
        self.assertEqual(end_res.status_code, 200)
        self.assertEqual(end_res.json()["status"], "completed")

        # Idempotent end call succeeds
        end_again = self.client.post(
            "/api/interview/end",
            json={"interview_id": interview_id},
        )
        self.assertEqual(end_again.status_code, 200)

        # Cannot submit after ending
        msg_res = self.client.post(
            "/api/interview/message",
            json={"interview_id": interview_id, "answer": "B-tree index"},
        )
        self.assertEqual(msg_res.status_code, 409)

    @patch("services.llm_service.get_next_interviewer_message")
    def test_duplicate_submission_idempotency_and_in_flight_lock(self, mock_next: MagicMock) -> None:
        mock_next.side_effect = [
            ("Question 1?", False),
            ("Question 2?", False),
        ]

        start_res = self.client.post(
            "/api/interview/start",
            json={"topic": "TypeScript", "difficulty": "Easy"},
        )
        interview_id = start_res.json()["interview_id"]

        # Same client_message_id should not call LLM twice
        first = self.client.post(
            "/api/interview/message",
            json={
                "interview_id": interview_id,
                "answer": "TypeScript adds static types.",
                "client_message_id": "msg-123",
            },
        )
        second = self.client.post(
            "/api/interview/message",
            json={
                "interview_id": interview_id,
                "answer": "TypeScript adds static types.",
                "client_message_id": "msg-123",
            },
        )
        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(first.json()["message"], second.json()["message"])
        self.assertEqual(mock_next.call_count, 2)

        # Simulated concurrent lock returns 409
        session = session_store.get_session(interview_id)
        assert session is not None
        session.lock._locked = True  # type: ignore[attr-defined]
        try:
            conflict = self.client.post(
                "/api/interview/message",
                json={"interview_id": interview_id, "answer": "Another answer"},
            )
            self.assertEqual(conflict.status_code, 409)
        finally:
            session.lock._locked = False  # type: ignore[attr-defined]

    def test_invalid_topic_or_difficulty(self) -> None:
        bad_topic = self.client.post(
            "/api/interview/start",
            json={"topic": " ", "difficulty": "Easy"},
        )
        self.assertEqual(bad_topic.status_code, 422)

        bad_difficulty = self.client.post(
            "/api/interview/start",
            json={"topic": "Python", "difficulty": "Extreme"},
        )
        self.assertEqual(bad_difficulty.status_code, 422)

    def test_invalid_session_id(self) -> None:
        malformed = self.client.post(
            "/api/interview/message",
            json={"interview_id": "not-a-uuid", "answer": "hello"},
        )
        self.assertEqual(malformed.status_code, 422)

        missing = self.client.post(
            "/api/interview/message",
            json={"interview_id": str(uuid4()), "answer": "hello"},
        )
        self.assertEqual(missing.status_code, 404)

    @patch("services.llm_service.get_next_interviewer_message")
    def test_groq_api_failure_does_not_corrupt_history(self, mock_next: MagicMock) -> None:
        mock_next.side_effect = [
            ("Question 1?", False),
            groq.APITimeoutError(request=MagicMock()),
            ("Question 2 after retry?", False),
        ]

        start_res = self.client.post(
            "/api/interview/start",
            json={"topic": "Node.js", "difficulty": "Medium"},
        )
        interview_id = start_res.json()["interview_id"]

        fail_res = self.client.post(
            "/api/interview/message",
            json={"interview_id": interview_id, "answer": "Event loop handles async I/O."},
        )
        self.assertEqual(fail_res.status_code, 504)

        # Retry succeeds and history only contains one user turn
        retry_res = self.client.post(
            "/api/interview/message",
            json={"interview_id": interview_id, "answer": "Event loop handles async I/O."},
        )
        self.assertEqual(retry_res.status_code, 200)
        state = self.client.get(f"/api/interview/{interview_id}").json()
        self.assertEqual(len(state["messages"]), 3)

    @patch("services.llm_service.get_next_interviewer_message")
    def test_empty_llm_response_rejected(self, mock_next: MagicMock) -> None:
        mock_next.return_value = ("   ", False)
        res = self.client.post(
            "/api/interview/start",
            json={"topic": "FastAPI", "difficulty": "Easy"},
        )
        self.assertEqual(res.status_code, 502)

    @patch("services.llm_service._get_groq_client")
    @patch("services.llm_service.get_next_interviewer_message")
    def test_malformed_report_json(self, mock_next: MagicMock, mock_client: MagicMock) -> None:
        mock_next.return_value = ("Question 1?", False)
        start_res = self.client.post(
            "/api/interview/start",
            json={"topic": "DevOps", "difficulty": "Medium"},
        )
        interview_id = start_res.json()["interview_id"]

        fake_choice = MagicMock()
        fake_choice.message.content = "Not JSON at all"
        mock_client.return_value.chat.completions.create.return_value = MagicMock(
            choices=[fake_choice]
        )

        report_res = self.client.post(
            "/api/report/generate",
            json={"interview_id": interview_id},
        )
        self.assertEqual(report_res.status_code, 502)

    @patch("services.llm_service.generate_interview_report")
    @patch("services.llm_service.get_next_interviewer_message")
    def test_invalid_report_schema_rejected(self, mock_next: MagicMock, mock_report: MagicMock) -> None:
        mock_next.return_value = ("Question 1?", False)
        start_res = self.client.post(
            "/api/interview/start",
            json={"topic": "System Design", "difficulty": "Hard"},
        )
        interview_id = start_res.json()["interview_id"]

        # Invalid score (> 100) and invalid recommendation
        mock_report.return_value = {
            "score": 150,
            "strengths": "Strong",
            "weaknesses": "None",
            "revision_areas": "Caching",
            "verdict": "Good",
            "recommendation": "Maybe",
        }

        report_res = self.client.post(
            "/api/report/generate",
            json={"interview_id": interview_id},
        )
        self.assertEqual(report_res.status_code, 502)

    @patch("services.llm_service.generate_interview_report")
    @patch("services.llm_service.get_next_interviewer_message")
    def test_report_generation_and_caching(self, mock_next: MagicMock, mock_report: MagicMock) -> None:
        mock_next.return_value = ("Explain database sharding.", False)
        mock_report.return_value = {
            "score": 86,
            "strengths": "Candidate explained horizontal partitioning clearly. Provided solid trade-offs.",
            "weaknesses": "Could go deeper on cross-shard distributed transactions.",
            "revision_areas": "Consistent hashing, Cross-shard joins, Replication lag",
            "verdict": "Strong system design fundamentals with minor gaps in distributed transactions.",
            "recommendation": "Pass",
        }

        start_res = self.client.post(
            "/api/interview/start",
            json={"topic": "System Design", "difficulty": "Hard"},
        )
        interview_id = start_res.json()["interview_id"]

        res1 = self.client.post("/api/report/generate", json={"interview_id": interview_id})
        res2 = self.client.post("/api/report/generate", json={"interview_id": interview_id})

        self.assertEqual(res1.status_code, 200)
        self.assertEqual(res2.status_code, 200)
        body = res1.json()
        self.assertEqual(body["score"], 86)
        self.assertEqual(body["performance_category"], "Excellent")
        self.assertEqual(body["recommendation"], "Pass")
        self.assertEqual(res1.json(), res2.json())
        # Report cached after first generation
        mock_report.assert_called_once()


if __name__ == "__main__":
    unittest.main()
