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

router = APIRouter(prefix="/api/interview", tags=["interview"])


@router.post("/start", response_model=StartInterviewResponse, status_code=status.HTTP_201_CREATED)
async def start_interview(payload: StartInterviewRequest) -> StartInterviewResponse:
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
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Interview session not found.",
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
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Interview session not found.",
        )

    if session.lock.locked():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A response is already being generated for this interview. Please wait.",
        )

    async with session.lock:
        if payload.client_message_id and payload.client_message_id in session.processed_client_message_ids:
            cached = session.processed_client_message_ids[payload.client_message_id]
            return MessageResponse(**cached)

        if session.status == "completed":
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
            raise_safe_llm_http_error(exc, "submit_answer")

        cleaned_reply = (ai_message or "").strip()
        if not cleaned_reply:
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
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Interview session not found.",
        )

    async with session.lock:
        if session.status != "completed":
            session.status = "completed"
            session.completed_at = datetime.now(timezone.utc)

        return EndInterviewResponse(
            interview_id=session.interview_id,
            status=session.status,
            elapsed_seconds=session.elapsed_seconds(),
        )
