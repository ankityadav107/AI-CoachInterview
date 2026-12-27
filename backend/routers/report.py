from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, status
from fastapi.concurrency import run_in_threadpool
from pydantic import ValidationError

from config import PASS_SCORE_THRESHOLD
from schemas import (
    GenerateReportRequest,
    LLMReportPayload,
    PerformanceCategory,
    ReportResponse,
)
from services import llm_service
from services.error_handlers import raise_safe_llm_http_error
from services.session_store import session_store
from services.telemetry import log_event

router = APIRouter(prefix="/api/report", tags=["report"])


def _get_performance_category(score: int) -> PerformanceCategory:
    if score >= 85:
        return "Excellent"
    if score >= 70:
        return "Good"
    if score >= 55:
        return "Adequate"
    return "Weak"


@router.post("/generate", response_model=ReportResponse)
async def generate_report(payload: GenerateReportRequest) -> ReportResponse:
    session = session_store.get_session(payload.interview_id)
    if session is None:
        log_event(
            level="warning",
            event="interview_not_found",
            action="generate_report",
            interview_id=payload.interview_id,
            status_code=status.HTTP_404_NOT_FOUND,
            message="Interview session not found when generating report",
        )
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Interview session not found.",
        )

    async with session.lock:
        if session.report is not None:
            log_event(
                event="report_cache_hit",
                action="generate_report",
                interview_id=session.interview_id,
                status_code=status.HTTP_200_OK,
                message="Returned cached evaluation report",
            )
            return session.report

        if not session.conversation_history:
            log_event(
                level="warning",
                event="report_empty_interview",
                action="generate_report",
                interview_id=session.interview_id,
                status_code=status.HTTP_400_BAD_REQUEST,
                message="Cannot generate report for empty interview",
            )
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot generate a report for an empty interview.",
            )

        log_event(
            event="report_generation_started",
            action="generate_report",
            interview_id=session.interview_id,
            message="Generating interview performance report",
            details={"topic": session.topic, "difficulty": session.difficulty},
        )

        try:
            raw_report = await run_in_threadpool(
                llm_service.generate_interview_report,
                session.topic,
                session.difficulty,
                list(session.conversation_history),
            )
        except Exception as exc:
            raise_safe_llm_http_error(exc, "generate_report", interview_id=session.interview_id)

        try:
            validated = LLMReportPayload.model_validate(raw_report)
        except ValidationError as exc:
            raise_safe_llm_http_error(
                ValueError(f"Invalid report schema: {exc}"),
                "generate_report_validation",
                interview_id=session.interview_id,
            )

        if session.status != "completed":
            session.status = "completed"
            session.completed_at = datetime.now(timezone.utc)

        report = ReportResponse(
            interview_id=session.interview_id,
            topic=session.topic,
            difficulty=session.difficulty,
            score=validated.score,
            strengths=validated.strengths,
            weaknesses=validated.weaknesses,
            revision_areas=validated.revision_areas,
            verdict=validated.verdict,
            recommendation=validated.recommendation,
            performance_category=_get_performance_category(validated.score),
            pass_threshold=PASS_SCORE_THRESHOLD,
        )
        session.report = report

        log_event(
            event="report_generated",
            action="generate_report",
            interview_id=session.interview_id,
            status_code=status.HTTP_200_OK,
            message="Generated and validated performance report",
            details={
                "score": report.score,
                "recommendation": report.recommendation,
                "performance_category": report.performance_category,
            },
        )

        return report
