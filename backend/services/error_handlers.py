from __future__ import annotations

import logging

import groq
from fastapi import HTTPException, status

logger = logging.getLogger(__name__)


def raise_safe_llm_http_error(exc: Exception, context: str) -> None:
    """Translate internal/LLM exceptions into safe, consistent HTTP errors."""
    if isinstance(exc, groq.RateLimitError):
        logger.warning("Groq rate limit encountered during %s", context)
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="The AI service is currently rate-limited. Please wait a moment and try again.",
        ) from exc

    if isinstance(exc, (groq.APITimeoutError, TimeoutError)):
        logger.warning("Groq request timed out during %s", context)
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail="The AI service timed out while generating a response. Please try again.",
        ) from exc

    if isinstance(exc, groq.APIConnectionError):
        logger.error("Groq connection failure during %s", context)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to reach the AI service. Please check your connection and try again.",
        ) from exc

    if isinstance(exc, groq.AuthenticationError):
        logger.error("Groq authentication error during %s", context)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The AI service credentials are invalid or missing.",
        ) from exc

    if isinstance(exc, groq.NotFoundError):
        logger.error("Groq model/resource not found during %s", context)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="The configured AI model is unavailable on the server. Please contact the administrator.",
        ) from exc

    if isinstance(exc, (groq.APIStatusError, groq.GroqError)):
        logger.error("Groq API error during %s: status=%s", context, getattr(exc, "status_code", "unknown"))
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="The AI service returned an error. Please try again.",
        ) from exc

    if isinstance(exc, ValueError):
        message = str(exc)
        if "GROQ_API_KEY" in message:
            logger.error("Missing GROQ_API_KEY during %s", context)
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="The AI service is not configured on the server.",
            ) from exc
        logger.warning("Validation/parsing error during %s", context)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Received an invalid response from the AI service. Please try again.",
        ) from exc

    logger.exception("Unexpected error during %s", context)
    raise HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail="An unexpected error occurred while processing your request.",
    ) from exc
