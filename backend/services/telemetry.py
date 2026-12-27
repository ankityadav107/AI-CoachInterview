from __future__ import annotations

import contextvars
import json
import logging
import re
import sys
from datetime import datetime, timezone
from typing import Any

request_id_ctx: contextvars.ContextVar[str | None] = contextvars.ContextVar(
    "request_id", default=None
)
user_id_ctx: contextvars.ContextVar[str | None] = contextvars.ContextVar(
    "user_id", default=None
)

_SENSITIVE_KEY_RE = re.compile(
    r"(?i)(password|passphrase|secret|token|authorization|api[_-]?key|cookie|credential)"
)

_SECRET_PATTERNS = [
    (re.compile(r"gsk_[A-Za-z0-9_-]{8,}"), "[REDACTED_GROQ_KEY]"),
    (re.compile(r"(?i)(Bearer\s+)[A-Za-z0-9._-]+"), r"\1[REDACTED]"),
    (
        re.compile(r"\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b"),
        "[REDACTED_JWT]",
    ),
    (
        re.compile(
            r"""(?i)(["']?(?:api[_-]?key|token|secret|password|passphrase|authorization)["']?\s*[:=]\s*["']?)[^\s,;\"'}]+(["']?)"""
        ),
        r"\1[REDACTED]\2",
    ),
]


def redact_secrets(value: str | None) -> str | None:
    if value is None:
        return None
    sanitized = value
    for pattern, replacement in _SECRET_PATTERNS:
        sanitized = pattern.sub(replacement, sanitized)
    return sanitized


def sanitize_metadata(metadata: dict[str, Any] | None) -> dict[str, Any] | None:
    if not metadata:
        return None
    cleaned: dict[str, Any] = {}
    for key, raw_val in list(metadata.items())[:20]:
        safe_key = str(key)[:64]
        if _SENSITIVE_KEY_RE.search(safe_key):
            cleaned[safe_key] = "[REDACTED]"
        elif isinstance(raw_val, str):
            cleaned[safe_key] = redact_secrets(raw_val[:500])
        elif isinstance(raw_val, (int, float, bool)) or raw_val is None:
            cleaned[safe_key] = raw_val
        else:
            cleaned[safe_key] = redact_secrets(str(raw_val)[:500])
    return cleaned


class JsonLogFormatter(logging.Formatter):
    """Formats structured log records as single-line JSON for unified log aggregation."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "source": getattr(record, "source", "backend"),
            "event": getattr(record, "event", "log"),
            "request_id": getattr(record, "request_id", None) or request_id_ctx.get(),
            "user_id": getattr(record, "user_id", None) or user_id_ctx.get(),
            "message": redact_secrets(record.getMessage()),
        }

        for optional_key in (
            "action",
            "route",
            "interview_id",
            "status_code",
            "duration_ms",
            "details",
            "stack",
        ):
            val = getattr(record, optional_key, None)
            if val is not None:
                if isinstance(val, str):
                    payload[optional_key] = redact_secrets(val)
                else:
                    payload[optional_key] = val

        if record.exc_info:
            formatted_exc = self.formatException(record.exc_info)
            payload["stack"] = redact_secrets(formatted_exc)

        return json.dumps(payload, ensure_ascii=False, default=str)


def configure_logging(level: int = logging.INFO) -> logging.Logger:
    logger = logging.getLogger("ai_interview_coach")
    logger.setLevel(level)
    logger.propagate = False

    if not logger.handlers:
        handler = logging.StreamHandler(sys.stdout)
        handler.setLevel(level)
        handler.setFormatter(JsonLogFormatter())
        logger.addHandler(handler)

    return logger


app_logger = configure_logging()


def log_event(
    *,
    level: str = "info",
    source: str = "backend",
    event: str,
    message: str,
    action: str | None = None,
    route: str | None = None,
    interview_id: str | None = None,
    request_id: str | None = None,
    user_id: str | None = None,
    status_code: int | None = None,
    duration_ms: int | None = None,
    details: dict[str, Any] | None = None,
    stack: str | None = None,
    exc_info: Any = None,
) -> None:
    numeric_level = {
        "debug": logging.DEBUG,
        "info": logging.INFO,
        "warn": logging.WARNING,
        "warning": logging.WARNING,
        "error": logging.ERROR,
    }.get(level.lower(), logging.INFO)

    extra: dict[str, Any] = {
        "source": source,
        "event": event,
        "action": action,
        "route": route,
        "interview_id": interview_id,
        "request_id": request_id or request_id_ctx.get(),
        "user_id": user_id or user_id_ctx.get(),
        "status_code": status_code,
        "duration_ms": duration_ms,
        "details": sanitize_metadata(details),
        "stack": redact_secrets(stack[:4000]) if stack else None,
    }
    app_logger.log(numeric_level, redact_secrets(message) or "", extra=extra, exc_info=exc_info)
