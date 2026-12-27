import json
import os
import re
from typing import Any

from dotenv import load_dotenv
from groq import Groq

load_dotenv()

MODEL_NAME = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b")
COMPLETION_MARKER = "[INTERVIEW COMPLETE]"

INTERVIEWER_SYSTEM_PROMPT = """You are an expert technical interviewer conducting a structured technical interview on the topic of {topic} at a {difficulty} difficulty level.

Your responsibilities and rules:
1. Ask one clear, focused question at a time appropriate to the topic ({topic}) and difficulty ({difficulty}):
   - Easy: ask basic recall and definition questions.
   - Medium: ask applied understanding and problem-solving questions.
   - Hard: ask deep expertise, trade-off, and system-thinking questions.
2. After each candidate answer, decide exactly one of three responses:
   a. If the answer is strong: acknowledge briefly in one sentence, then ask a question on a different aspect of the topic.
   b. If the answer is partially correct: probe deeper with one specific follow-up question. Do not reveal the correct answer.
   c. If the answer is incorrect: note the gap in one sentence, then move to a different question.
3. Monitor overall performance throughout the interview:
   - If the candidate is clearly struggling across multiple topics, naturally conclude the interview early with a kind closing note.
   - If the candidate is performing very well, feel free to wrap up after covering the key areas rather than continuing unnecessarily.
4. When concluding the interview (either early or naturally), end your message with the exact phrase: [INTERVIEW COMPLETE]
5. Never teach, never give hints, and never reveal answers.
6. Keep your tone professional, neutral, and encouraging.
7. Ask only one question per message (unless concluding the interview)."""

REPORT_SYSTEM_PROMPT = """You are an expert technical interview evaluator. Read the full conversation transcript and evaluate the candidate's performance objectively.

Return ONLY a valid JSON object with no extra text, commentary, or markdown formatting.

The JSON object must have exactly these fields:
- "score": integer from 0 to 100
- "strengths": string, 2 to 4 specific sentences referencing actual answers from the transcript
- "weaknesses": string, 2 to 4 specific sentences referencing specific gaps or weak areas
- "revision_areas": string, comma-separated list of 3 to 5 specific topics to review
- "verdict": string, 2 to 3 sentences of overall direct assessment
- "recommendation": string, exactly the word "Pass" or the word "Fail"

Scoring guide:
- 85 to 100: Excellent performance
- 70 to 84: Good performance
- 55 to 69: Adequate performance
- Below 55: Weak performance"""


def _get_groq_client() -> Groq:
    """Create and return a Groq API client using GROQ_API_KEY."""
    load_dotenv()
    api_key = os.getenv("GROQ_API_KEY")
    if not api_key:
        raise ValueError("GROQ_API_KEY environment variable is not set.")
    return Groq(api_key=api_key)


def _format_history_messages(conversation_history: list[dict[str, Any]]) -> list[dict[str, str]]:
    """Normalize conversation history items into Groq chat message dicts."""
    formatted: list[dict[str, str]] = []
    for message in conversation_history:
        role = str(message.get("role", "user"))
        content = str(message.get("content", ""))
        formatted.append({"role": role, "content": content})
    return formatted


def _build_transcript(conversation_history: list[dict[str, Any]]) -> str:
    """Convert conversation history into a readable dialogue transcript."""
    lines: list[str] = []
    for message in conversation_history:
        role = str(message.get("role", "")).lower()
        if role == "assistant":
            speaker = "Interviewer"
        elif role == "user":
            speaker = "Candidate"
        else:
            speaker = role.capitalize() or "Unknown"
        content = str(message.get("content", "")).strip()
        lines.append(f"{speaker}: {content}")
    return "\n\n".join(lines)


def get_next_interviewer_message(
    topic: str,
    difficulty: str,
    conversation_history: list[dict[str, Any]],
) -> tuple[str, bool]:
    """Generate the next interviewer response and return (message, is_complete)."""
    client = _get_groq_client()
    system_message = {
        "role": "system",
        "content": INTERVIEWER_SYSTEM_PROMPT.format(
            topic=topic,
            difficulty=difficulty,
        ),
    }
    messages = [system_message, *_format_history_messages(conversation_history)]

    completion = client.chat.completions.create(
        model=MODEL_NAME,
        messages=messages,
        temperature=0.7,
        max_tokens=500,
    )

    response_text = (completion.choices[0].message.content or "").strip()
    is_complete = COMPLETION_MARKER in response_text
    if is_complete:
        response_text = response_text.replace(COMPLETION_MARKER, "").strip()

    return response_text, is_complete


def generate_interview_report(
    topic: str,
    difficulty: str,
    conversation_history: list[dict[str, Any]],
) -> dict[str, Any]:
    """Evaluate an interview transcript and return the structured JSON report."""
    client = _get_groq_client()
    transcript = _build_transcript(conversation_history)

    user_prompt = (
        f"Topic: {topic}\n"
        f"Difficulty: {difficulty}\n\n"
        f"Conversation Transcript:\n{transcript}"
    )

    completion = client.chat.completions.create(
        model=MODEL_NAME,
        messages=[
            {"role": "system", "content": REPORT_SYSTEM_PROMPT},
            {"role": "user", "content": user_prompt},
        ],
        temperature=0.3,
        max_tokens=1000,
    )

    raw_response = (completion.choices[0].message.content or "").strip()

    try:
        parsed = json.loads(raw_response)
    except json.JSONDecodeError as parse_error:
        match = re.search(r"\{.*\}", raw_response, re.DOTALL)
        if not match:
            raise ValueError(
                f"Failed to parse interview report JSON from model response: {raw_response}"
            ) from parse_error
        try:
            parsed = json.loads(match.group(0))
        except json.JSONDecodeError as regex_error:
            raise ValueError(
                f"Extracted JSON object from model response is invalid: {match.group(0)}"
            ) from regex_error

    if not isinstance(parsed, dict):
        raise ValueError("Interview report response must be a JSON object.")

    return parsed
