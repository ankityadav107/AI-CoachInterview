from __future__ import annotations

from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, HTTPException, status
from fastapi.concurrency import run_in_threadpool

from config import MAX_INTERVIEW_DURATION_SECONDS, MAX_INTERVIEW_QUESTIONS
from schemas import (
    EndInterviewRequest,
    EndInterviewResponse,
    InterviewStateResponse,
    MessageRequest,
    MessageResponse,
    StartInterviewRequest,
    StartInterviewResponse,
    TranscriptMessage,
)
from services import llm_service
from services.error_handlers import raise_safe_llm_http_error
from services.session_store import session_store
from services.telemetry import log_event

router = APIRouter(prefix="/api/interview", tags=["interview"])


@router.post("/start", response_model=StartInterviewResponse, status_code=status.HTTP_201_CREATED)
async def start_interview(payload: StartInterviewRequest) -> StartInterviewResponse:
    log_event(
        event="interview_start_requested",
        action="start_interview",
        message="Starting new interview session",
        details={"topic": payload.topic, "difficulty": payload.difficulty},
    )
    try:
        first_message, is_complete = await run_in_threadpool(
            llm_service.get_next_interviewer_message,
            payload.topic,
            payload.difficulty,
            [],
        )
    except Exception as exc:
        raise_safe_llm_http_error(exc, "start_interview")

    cleaned_message = (first_message or "").strip()
    if not cleaned_message:
        log_event(
            level="error",
            event="llm_empty_response",
            action="start_interview",
            status_code=status.HTTP_502_BAD_GATEWAY,
            message="Received empty opening question from AI service",
        )
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Received an empty opening question from the AI service. Please try again.",
        )

    initial_status = "completed" if is_complete else "active"
    session = session_store.create_session(
        topic=payload.topic,
        difficulty=payload.difficulty,
        initial_message=cleaned_message,
        status=initial_status,
    )
    log_event(
        event="interview_started",
        action="start_interview",
        interview_id=session.interview_id,
        status_code=status.HTTP_201_CREATED,
        message="Interview session initialized",
        details={"topic": session.topic, "difficulty": session.difficulty, "status": session.status},
    )

    return StartInterviewResponse(
        interview_id=session.interview_id,
        topic=session.topic,
        difficulty=session.difficulty,
        status=session.status,
        message=cleaned_message,
        question_count=session.question_count,
        max_questions=MAX_INTERVIEW_QUESTIONS,
        max_duration_seconds=MAX_INTERVIEW_DURATION_SECONDS,
        started_at=session.started_at,
    )


@router.get("/{interview_id}", response_model=InterviewStateResponse)
async def get_interview_state(interview_id: str) -> InterviewStateResponse:
    try:
        UUID(interview_id)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid interview_id format.",
        ) from exc

    session = session_store.get_session(interview_id)
    if session is None:
        log_event(
            level="warning",
            event="interview_not_found",
            action="get_interview_state",
            interview_id=interview_id,
            status_code=status.HTTP_404_NOT_FOUND,
            message="Interview session not found",
        )
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Interview session not found.",
        )

    log_event(
        event="interview_state_fetched",
        action="get_interview_state",
        interview_id=session.interview_id,
        status_code=status.HTTP_200_OK,
        message="Fetched interview session state",
        details={"status": session.status, "question_count": session.question_count},
    )

    return InterviewStateResponse(
        interview_id=session.interview_id,
        topic=session.topic,
        difficulty=session.difficulty,
        status=session.status,
        messages=[
            TranscriptMessage(
                role="assistant" if msg["role"] == "assistant" else "user",
                content=msg["content"],
            )
            for msg in session.conversation_history
        ],
        question_count=session.question_count,
        max_questions=MAX_INTERVIEW_QUESTIONS,
        max_duration_seconds=MAX_INTERVIEW_DURATION_SECONDS,
        started_at=session.started_at,
        elapsed_seconds=session.elapsed_seconds(),
    )


@router.post("/message", response_model=MessageResponse)
async def submit_answer(payload: MessageRequest) -> MessageResponse:
    session = session_store.get_session(payload.interview_id)
    if session is None:
        log_event(
            level="warning",
            event="interview_not_found",
            action="submit_answer",
            interview_id=payload.interview_id,
            status_code=status.HTTP_404_NOT_FOUND,
            message="Interview session not found when submitting answer",
        )
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Interview session not found.",
        )

    if session.lock.locked():
        log_event(
            level="warning",
            event="interview_concurrent_lock_rejected",
            action="submit_answer",
            interview_id=payload.interview_id,
            status_code=status.HTTP_409_CONFLICT,
            message="Rejected concurrent answer submission while turn in flight",
        )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A response is already being generated for this interview. Please wait.",
        )

    async with session.lock:
        if payload.client_message_id and payload.client_message_id in session.processed_client_message_ids:
            cached = session.processed_client_message_ids[payload.client_message_id]
            log_event(
                event="interview_duplicate_idempotent_hit",
                action="submit_answer",
                interview_id=session.interview_id,
                status_code=status.HTTP_200_OK,
                message="Returned idempotent cached interviewer reply",
            )
            return MessageResponse(**cached)

        if session.status == "completed":
            log_event(
                level="warning",
                event="interview_already_completed",
                action="submit_answer",
                interview_id=session.interview_id,
                status_code=status.HTTP_409_CONFLICT,
                message="Attempted answer submission after interview completion",
            )
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This interview has already been completed.",
            )

        elapsed = session.elapsed_seconds()
        limit_reached = (
            session.question_count >= MAX_INTERVIEW_QUESTIONS
            or elapsed >= MAX_INTERVIEW_DURATION_SECONDS
        )

        if limit_reached:
            closing_message = (
                "Thank you for your response. We have reached the session limit for this "
                "interview, so we will wrap up here. You can now view your performance report."
            )
            session.conversation_history.append({"role": "user", "content": payload.answer})
            session.conversation_history.append({"role": "assistant", "content": closing_message})
            session.status = "completed"
            session.completed_at = datetime.now(timezone.utc)

            log_event(
                event="interview_limit_reached",
                action="submit_answer",
                interview_id=session.interview_id,
                status_code=status.HTTP_200_OK,
                message="Interview concluded after reaching configured limit",
                details={"question_count": session.question_count, "elapsed_seconds": elapsed},
            )

            response_data = MessageResponse(
                interview_id=session.interview_id,
                message=closing_message,
                is_complete=True,
                status=session.status,
                question_count=session.question_count,
                max_questions=MAX_INTERVIEW_QUESTIONS,
                elapsed_seconds=session.elapsed_seconds(),
            )
            if payload.client_message_id:
                session.processed_client_message_ids[payload.client_message_id] = response_data.model_dump()
            return response_data

        candidate_history = [
            *session.conversation_history,
            {"role": "user", "content": payload.answer},
        ]

        try:
            ai_message, is_complete = await run_in_threadpool(
                llm_service.get_next_interviewer_message,
                session.topic,
                session.difficulty,
                candidate_history,
            )
        except Exception as exc:
            raise_safe_llm_http_error(exc, "submit_answer", interview_id=session.interview_id)

        cleaned_reply = (ai_message or "").strip()
        if not cleaned_reply:
            log_event(
                level="error",
                event="llm_empty_response",
                action="submit_answer",
                interview_id=session.interview_id,
                status_code=status.HTTP_502_BAD_GATEWAY,
                message="Received empty response from AI interviewer",
            )
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Received an empty response from the AI interviewer. Please retry.",
            )

        session.conversation_history.append({"role": "user", "content": payload.answer})
        session.conversation_history.append({"role": "assistant", "content": cleaned_reply})

        if is_complete:
            session.status = "completed"
            session.completed_at = datetime.now(timezone.utc)
        else:
            session.question_count += 1

        log_event(
            event="interview_answer_completed" if is_complete else "interview_answer_submitted",
            action="submit_answer",
            interview_id=session.interview_id,
            status_code=status.HTTP_200_OK,
            message="Processed candidate answer and generated next interviewer message",
            details={
                "is_complete": is_complete,
                "question_count": session.question_count,
                "answer_length": len(payload.answer),
            },
        )

        response_data = MessageResponse(
            interview_id=session.interview_id,
            message=cleaned_reply,
            is_complete=is_complete,
            status=session.status,
            question_count=session.question_count,
            max_questions=MAX_INTERVIEW_QUESTIONS,
            elapsed_seconds=session.elapsed_seconds(),
        )
        if payload.client_message_id:
            session.processed_client_message_ids[payload.client_message_id] = response_data.model_dump()
        return response_data


@router.post("/end", response_model=EndInterviewResponse)
async def end_interview(payload: EndInterviewRequest) -> EndInterviewResponse:
    session = session_store.get_session(payload.interview_id)
    if session is None:
        log_event(
            level="warning",
            event="interview_not_found",
            action="end_interview",
            interview_id=payload.interview_id,
            status_code=status.HTTP_404_NOT_FOUND,
            message="Interview session not found when ending interview",
        )
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Interview session not found.",
        )

    async with session.lock:
        if session.status != "completed":
            session.status = "completed"
            session.completed_at = datetime.now(timezone.utc)

        log_event(
            event="interview_ended_manually",
            action="end_interview",
            interview_id=session.interview_id,
            status_code=status.HTTP_200_OK,
            message="Interview concluded by candidate",
            details={"question_count": session.question_count},
        )

        return EndInterviewResponse(
            interview_id=session.interview_id,
            status=session.status,
            elapsed_seconds=session.elapsed_seconds(),
        )
