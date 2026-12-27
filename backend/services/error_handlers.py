from __future__ import annotations

import groq
from fastapi import HTTPException, status

from services.telemetry import log_event


def raise_safe_llm_http_error(
    exc: Exception,
    context: str,
    interview_id: str | None = None,
) -> None:
    """Translate internal/LLM exceptions into safe HTTP errors and log centrally."""
    if isinstance(exc, groq.RateLimitError):
        log_event(
            level="warning",
            event="llm_rate_limit",
            action=context,
            interview_id=interview_id,
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            message="Groq rate limit encountered",
        )
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="The AI service is currently rate-limited. Please wait a moment and try again.",
        ) from exc

    if isinstance(exc, (groq.APITimeoutError, TimeoutError)):
        log_event(
            level="warning",
            event="llm_timeout",
            action=context,
            interview_id=interview_id,
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            message="Groq request timed out",
        )
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail="The AI service timed out while generating a response. Please try again.",
        ) from exc

    if isinstance(exc, groq.APIConnectionError):
        log_event(
            level="error",
            event="llm_connection_error",
            action=context,
            interview_id=interview_id,
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            message="Groq connection failure",
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to reach the AI service. Please check your connection and try again.",
        ) from exc

    if isinstance(exc, groq.AuthenticationError):
        log_event(
            level="error",
            event="llm_auth_error",
            action=context,
            interview_id=interview_id,
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            message="Groq authentication error",
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The AI service credentials are invalid or missing.",
        ) from exc

    if isinstance(exc, groq.NotFoundError):
        log_event(
            level="error",
            event="llm_model_not_found",
            action=context,
            interview_id=interview_id,
            status_code=status.HTTP_502_BAD_GATEWAY,
            message="Configured Groq model unavailable",
        )
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="The configured AI model is unavailable on the server. Please contact the administrator.",
        ) from exc

    if isinstance(exc, (groq.APIStatusError, groq.GroqError)):
        log_event(
            level="error",
            event="llm_api_error",
            action=context,
            interview_id=interview_id,
            status_code=status.HTTP_502_BAD_GATEWAY,
            message=f"Groq API error: status={getattr(exc, 'status_code', 'unknown')}",
        )
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="The AI service returned an error. Please try again.",
        ) from exc

    if isinstance(exc, ValueError):
        message = str(exc)
        if "GROQ_API_KEY" in message:
            log_event(
                level="error",
                event="llm_missing_api_key",
                action=context,
                interview_id=interview_id,
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                message="Missing GROQ_API_KEY on server",
            )
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="The AI service is not configured on the server.",
            ) from exc
        log_event(
            level="warning",
            event="llm_invalid_output",
            action=context,
            interview_id=interview_id,
            status_code=status.HTTP_502_BAD_GATEWAY,
            message=f"Validation or parsing failure during {context}",
        )
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Received an invalid response from the AI service. Please try again.",
        ) from exc

    log_event(
        level="error",
        event="llm_unexpected_error",
        action=context,
        interview_id=interview_id,
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        message=f"Unexpected error during {context}: {type(exc).__name__}",
        exc_info=exc,
    )
    raise HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail="An unexpected error occurred while processing your request.",
    ) from exc
