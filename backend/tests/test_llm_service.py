from __future__ import annotations

import os
import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from services import llm_service  # noqa: E402


class LLMServiceUnitTests(unittest.TestCase):
    def test_missing_api_key_raises_value_error(self) -> None:
        with patch("services.llm_service.load_dotenv"), patch.dict(
            os.environ, {}, clear=True
        ):
            with self.assertRaises(ValueError) as ctx:
                llm_service._get_groq_client()
            self.assertIn("GROQ_API_KEY", str(ctx.exception))

    @patch("services.llm_service._get_groq_client")
    def test_get_next_interviewer_message_formats_prompt_and_history(
        self, mock_get_client: MagicMock
    ) -> None:
        fake_choice = MagicMock()
        fake_choice.message.content = "  What is eventual consistency?  "
        mock_client = mock_get_client.return_value
        mock_client.chat.completions.create.return_value = MagicMock(choices=[fake_choice])

        reply, is_complete = llm_service.get_next_interviewer_message(
            "Distributed Systems",
            "Hard",
            [
                {"role": "assistant", "content": "Explain CAP theorem."},
                {"role": "user", "content": "CAP trades consistency for availability under partition."},
            ],
        )

        self.assertEqual(reply, "What is eventual consistency?")
        self.assertFalse(is_complete)

        call_kwargs = mock_client.chat.completions.create.call_args.kwargs
        self.assertEqual(call_kwargs["model"], llm_service.MODEL_NAME)
        self.assertEqual(call_kwargs["temperature"], 0.7)
        self.assertEqual(call_kwargs["max_tokens"], 500)
        messages = call_kwargs["messages"]
        self.assertEqual(messages[0]["role"], "system")
        self.assertIn("Distributed Systems", messages[0]["content"])
        self.assertIn("Hard", messages[0]["content"])
        self.assertEqual(len(messages), 3)

    @patch("services.llm_service._get_groq_client")
    def test_get_next_interviewer_message_detects_and_strips_completion_marker(
        self, mock_get_client: MagicMock
    ) -> None:
        fake_choice = MagicMock()
        fake_choice.message.content = (
            "Thank you for your thoughtful answers today. [INTERVIEW COMPLETE]"
        )
        mock_get_client.return_value.chat.completions.create.return_value = MagicMock(
            choices=[fake_choice]
        )

        reply, is_complete = llm_service.get_next_interviewer_message(
            "Python", "Easy", [{"role": "user", "content": "Lists are mutable."}]
        )

        self.assertTrue(is_complete)
        self.assertEqual(reply, "Thank you for your thoughtful answers today.")
        self.assertNotIn(llm_service.COMPLETION_MARKER, reply)

    def test_build_transcript_labels_speakers_cleanly(self) -> None:
        transcript = llm_service._build_transcript(
            [
                {"role": "assistant", "content": "Question 1"},
                {"role": "user", "content": "Answer 1"},
            ]
        )
        self.assertEqual(transcript, "Interviewer: Question 1\n\nCandidate: Answer 1")

    @patch("services.llm_service._get_groq_client")
    def test_generate_interview_report_extracts_fenced_json_fallback(
        self, mock_get_client: MagicMock
    ) -> None:
        fake_choice = MagicMock()
        fake_choice.message.content = (
            "Here is the evaluation:\n```json\n"
            '{"score": 78, "strengths": "Clear explanations.", '
            '"weaknesses": "Missed edge cases.", "revision_areas": "Caching, Indexing", '
            '"verdict": "Solid performance.", "recommendation": "Pass"}\n```'
        )
        mock_client = mock_get_client.return_value
        mock_client.chat.completions.create.return_value = MagicMock(choices=[fake_choice])

        report = llm_service.generate_interview_report(
            "PostgreSQL",
            "Medium",
            [
                {"role": "assistant", "content": "Explain indexes."},
                {"role": "user", "content": "B-trees speed up lookups."},
            ],
        )

        self.assertEqual(report["score"], 78)
        self.assertEqual(report["recommendation"], "Pass")
        call_kwargs = mock_client.chat.completions.create.call_args.kwargs
        self.assertEqual(call_kwargs["temperature"], 0.3)
        self.assertEqual(call_kwargs["max_tokens"], 1000)

    @patch("services.llm_service._get_groq_client")
    def test_generate_interview_report_rejects_non_dict_or_invalid_json(
        self, mock_get_client: MagicMock
    ) -> None:
        for bad_output in ["No JSON here", "{bad: json}", '["not", "an", "object"]']:
            with self.subTest(bad_output=bad_output):
                fake_choice = MagicMock()
                fake_choice.message.content = bad_output
                mock_get_client.return_value.chat.completions.create.return_value = MagicMock(
                    choices=[fake_choice]
                )
                with self.assertRaises(ValueError):
                    llm_service.generate_interview_report(
                        "React", "Easy", [{"role": "user", "content": "JSX"}]
                    )


if __name__ == "__main__":
    unittest.main()
