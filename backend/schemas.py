import re
from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


DifficultyLevel = Literal["Easy", "Medium", "Hard"]
InterviewStatus = Literal["active", "completed"]
RecommendationType = Literal["Pass", "Fail"]
PerformanceCategory = Literal["Excellent", "Good", "Adequate", "Weak"]


def _normalize_text(value: str) -> str:
    return " ".join(value.strip().split())


class StrictBaseModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class StartInterviewRequest(StrictBaseModel):
    topic: str = Field(..., min_length=2, max_length=100)
    difficulty: DifficultyLevel

    @field_validator("topic")
    @classmethod
    def validate_topic(cls, value: str) -> str:
        normalized = _normalize_text(value)
        if len(normalized) < 2:
            raise ValueError("Topic must be at least 2 characters long.")
        if any(ord(ch) < 32 for ch in normalized):
            raise ValueError("Topic contains invalid control characters.")
        return normalized


class StartInterviewResponse(BaseModel):
    interview_id: str
    topic: str
    difficulty: DifficultyLevel
    status: InterviewStatus
    message: str
    question_count: int
    max_questions: int
    max_duration_seconds: int
    started_at: datetime


class MessageRequest(StrictBaseModel):
    interview_id: str
    answer: str = Field(..., min_length=1, max_length=5000)
    client_message_id: str | None = Field(default=None, max_length=128)

    @field_validator("interview_id")
    @classmethod
    def validate_interview_id(cls, value: str) -> str:
        try:
            UUID(value)
        except ValueError as exc:
            raise ValueError("Invalid interview_id format.") from exc
        return value

    @field_validator("answer")
    @classmethod
    def validate_answer(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Answer cannot be empty.")
        return stripped


class MessageResponse(BaseModel):
    interview_id: str
    message: str
    is_complete: bool
    status: InterviewStatus
    question_count: int
    max_questions: int
    elapsed_seconds: int


class EndInterviewRequest(StrictBaseModel):
    interview_id: str

    @field_validator("interview_id")
    @classmethod
    def validate_interview_id(cls, value: str) -> str:
        try:
            UUID(value)
        except ValueError as exc:
            raise ValueError("Invalid interview_id format.") from exc
        return value


class EndInterviewResponse(BaseModel):
    interview_id: str
    status: InterviewStatus
    elapsed_seconds: int


class TranscriptMessage(BaseModel):
    role: Literal["assistant", "user"]
    content: str


class InterviewStateResponse(BaseModel):
    interview_id: str
    topic: str
    difficulty: DifficultyLevel
    status: InterviewStatus
    messages: list[TranscriptMessage]
    question_count: int
    max_questions: int
    max_duration_seconds: int
    started_at: datetime
    elapsed_seconds: int


class GenerateReportRequest(StrictBaseModel):
    interview_id: str

    @field_validator("interview_id")
    @classmethod
    def validate_interview_id(cls, value: str) -> str:
        try:
            UUID(value)
        except ValueError as exc:
            raise ValueError("Invalid interview_id format.") from exc
        return value


class LLMReportPayload(BaseModel):
    """Validates the raw JSON dictionary returned by llm_service.generate_interview_report."""

    model_config = ConfigDict(extra="ignore")

    score: int = Field(..., ge=0, le=100)
    strengths: str = Field(..., min_length=1)
    weaknesses: str = Field(..., min_length=1)
    revision_areas: str = Field(..., min_length=1)
    verdict: str = Field(..., min_length=1)
    recommendation: RecommendationType

    @field_validator("score", mode="before")
    @classmethod
    def reject_bool_or_float_score(cls, value: object) -> object:
        if isinstance(value, bool) or isinstance(value, float):
            raise ValueError("Score must be an integer between 0 and 100.")
        return value

    @field_validator("strengths", "weaknesses", "revision_areas", "verdict")
    @classmethod
    def validate_non_empty_text(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Report field must not be empty.")
        return stripped


class ReportResponse(BaseModel):
    interview_id: str
    topic: str
    difficulty: DifficultyLevel
    score: int = Field(..., ge=0, le=100)
    strengths: str
    weaknesses: str
    revision_areas: str
    verdict: str
    recommendation: RecommendationType
    performance_category: PerformanceCategory
    pass_threshold: int


class HealthResponse(BaseModel):
    status: str


class FrontendLogPayload(StrictBaseModel):
    level: Literal["info", "warn", "error"] = "info"
    event: str = Field(..., min_length=1, max_length=100)
    action: str = Field(..., min_length=1, max_length=100)
    route: str | None = Field(default=None, max_length=300)
    interview_id: str | None = Field(default=None, max_length=128)
    request_id: str | None = Field(default=None, max_length=64)
    status_code: int | None = Field(default=None, ge=0, le=599)
    message: str = Field(..., min_length=1, max_length=2000)
    stack: str | None = Field(default=None, max_length=4000)
    metadata: dict[str, Any] | None = None

    @field_validator("metadata")
    @classmethod
    def validate_metadata_size(cls, value: dict[str, Any] | None) -> dict[str, Any] | None:
        if value is None:
            return None
        if len(value) > 20:
            raise ValueError("Metadata cannot exceed 20 keys.")
        return value


class FrontendLogResponse(BaseModel):
    accepted: bool
    request_id: str | None = None


_EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class RegisterRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., min_length=2, max_length=80)
    email: str = Field(..., min_length=3, max_length=254)
    password: str = Field(..., min_length=8, max_length=128)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        normalized = _normalize_text(value)
        if len(normalized) < 2:
            raise ValueError("Name must be at least 2 characters long.")
        if any(ord(ch) < 32 for ch in normalized):
            raise ValueError("Name contains invalid control characters.")
        return normalized

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not _EMAIL_PATTERN.match(normalized):
            raise ValueError("Please enter a valid email address.")
        return normalized

    @field_validator("password")
    @classmethod
    def validate_password(cls, value: str) -> str:
        if any(ord(ch) < 32 for ch in value):
            raise ValueError("Password contains invalid control characters.")
        if not any(ch.isalpha() for ch in value) or not any(ch.isdigit() for ch in value):
            raise ValueError("Password must include at least one letter and one number.")
        return value


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str = Field(..., min_length=3, max_length=254)
    password: str = Field(..., min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not _EMAIL_PATTERN.match(normalized):
            raise ValueError("Please enter a valid email address.")
        return normalized


class UserPublic(BaseModel):
    id: str
    name: str
    email: str
    created_at: datetime


class AuthTokenResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int
    user: UserPublic


class LogoutResponse(BaseModel):
    message: str
