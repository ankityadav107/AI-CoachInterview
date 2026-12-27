"""In-memory session store for the AI Interview Coach MVP.

Limitations:
- Session state is stored in process memory and is lost on server restart.
- Not shared across multiple worker processes or horizontally scaled instances.
- Suitable only for local single-process MVP usage; replace with Redis/DB for production.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from schemas import DifficultyLevel, InterviewStatus, ReportResponse


@dataclass
class InterviewSession:
    interview_id: str
    user_id: str
    topic: str
    difficulty: DifficultyLevel
    status: InterviewStatus = "active"
    conversation_history: list[dict[str, str]] = field(default_factory=list)
    question_count: int = 0
    started_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))
    completed_at: datetime | None = None
    report: ReportResponse | None = None
    processed_client_message_ids: dict[str, dict[str, Any]] = field(default_factory=dict)
    in_flight: bool = False
    lock: asyncio.Lock = field(default_factory=asyncio.Lock, repr=False)

    def elapsed_seconds(self) -> int:
        end_time = self.completed_at or datetime.now(timezone.utc)
        return max(0, int((end_time - self.started_at).total_seconds()))


class InMemorySessionStore:
    def __init__(self) -> None:
        self._sessions: dict[str, InterviewSession] = {}

    def create_session(
        self,
        user_id: str,
        topic: str,
        difficulty: DifficultyLevel,
        initial_message: str,
        status: InterviewStatus = "active",
    ) -> InterviewSession:
        interview_id = str(uuid4())
        session = InterviewSession(
            interview_id=interview_id,
            user_id=user_id,
            topic=topic,
            difficulty=difficulty,
            status=status,
            conversation_history=[{"role": "assistant", "content": initial_message}],
            question_count=1,
            completed_at=datetime.now(timezone.utc) if status == "completed" else None,
        )
        self._sessions[interview_id] = session
        return session

    def get_session(self, interview_id: str) -> InterviewSession | None:
        return self._sessions.get(interview_id)

    def clear(self) -> None:
        self._sessions.clear()


session_store = InMemorySessionStore()
