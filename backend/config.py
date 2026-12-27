import os
import secrets
from dotenv import load_dotenv

load_dotenv()


def _get_int_env(name: str, default: int, min_value: int = 1) -> int:
    raw = os.getenv(name)
    if raw is None:
        return default
    try:
        value = int(raw)
        return value if value >= min_value else default
    except ValueError:
        return default


_INSECURE_AUTH_SECRET_PLACEHOLDERS = {
    "replace_with_a_long_random_secret",
    "your_auth_secret_key_here",
    "changeme",
    "secret",
    "default",
}


def is_production_env() -> bool:
    return bool(
        os.getenv("RENDER")
        or os.getenv("ENVIRONMENT", "").strip().lower() == "production"
        or os.getenv("NODE_ENV", "").strip().lower() == "production"
    )


def resolve_auth_secret(raw_secret: str | None, *, production: bool) -> tuple[str, bool]:
    configured = (raw_secret or "").strip()
    if not configured:
        if production:
            raise RuntimeError(
                "AUTH_SECRET_KEY must be configured with at least 32 characters in production."
            )
        return secrets.token_urlsafe(32), True

    if configured.lower() in _INSECURE_AUTH_SECRET_PLACEHOLDERS or len(configured) < 32:
        raise RuntimeError(
            "AUTH_SECRET_KEY must be at least 32 characters and must not use a placeholder value."
        )
    return configured, False


MAX_INTERVIEW_QUESTIONS: int = _get_int_env("MAX_INTERVIEW_QUESTIONS", 8)
MAX_INTERVIEW_DURATION_SECONDS: int = _get_int_env("MAX_INTERVIEW_DURATION_SECONDS", 1800)
PASS_SCORE_THRESHOLD: int = _get_int_env("PASS_SCORE_THRESHOLD", 70)

_raw_origins = os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
CORS_ORIGINS: list[str] = [
    origin.strip().rstrip("/") for origin in _raw_origins.split(",") if origin.strip()
]

_DEFAULT_CORS_ORIGIN_REGEX = r"^https://ai-coach-interview(-[a-z0-9-]+)?\.vercel\.app$"
_raw_origin_regex = os.getenv("CORS_ORIGIN_REGEX")
CORS_ORIGIN_REGEX: str | None = (
    _DEFAULT_CORS_ORIGIN_REGEX
    if _raw_origin_regex is None
    else (_raw_origin_regex.strip() or None)
)

AUTH_SECRET_KEY, AUTH_EPHEMERAL_SECRET_USED = resolve_auth_secret(
    os.getenv("AUTH_SECRET_KEY"),
    production=is_production_env(),
)
AUTH_TOKEN_TTL_SECONDS: int = _get_int_env("AUTH_TOKEN_TTL_SECONDS", 86400)
LOGIN_RATE_LIMIT_MAX_ATTEMPTS: int = _get_int_env("LOGIN_RATE_LIMIT_MAX_ATTEMPTS", 5)
LOGIN_RATE_LIMIT_EMAIL_MAX_ATTEMPTS: int = _get_int_env("LOGIN_RATE_LIMIT_EMAIL_MAX_ATTEMPTS", 15)
LOGIN_RATE_LIMIT_WINDOW_SECONDS: int = _get_int_env("LOGIN_RATE_LIMIT_WINDOW_SECONDS", 60)
REGISTER_RATE_LIMIT_MAX_ATTEMPTS: int = _get_int_env("REGISTER_RATE_LIMIT_MAX_ATTEMPTS", 10)
REGISTER_RATE_LIMIT_WINDOW_SECONDS: int = _get_int_env("REGISTER_RATE_LIMIT_WINDOW_SECONDS", 60)
TRUSTED_PROXY_COUNT: int = _get_int_env(
    "TRUSTED_PROXY_COUNT",
    1 if os.getenv("RENDER") else 0,
    min_value=0,
)
