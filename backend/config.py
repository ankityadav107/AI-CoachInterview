import os
from dotenv import load_dotenv

load_dotenv()


def _get_int_env(name: str, default: int) -> int:
    raw = os.getenv(name)
    if raw is None:
        return default
    try:
        value = int(raw)
        return value if value > 0 else default
    except ValueError:
        return default


MAX_INTERVIEW_QUESTIONS: int = _get_int_env("MAX_INTERVIEW_QUESTIONS", 8)
MAX_INTERVIEW_DURATION_SECONDS: int = _get_int_env("MAX_INTERVIEW_DURATION_SECONDS", 1800)
PASS_SCORE_THRESHOLD: int = _get_int_env("PASS_SCORE_THRESHOLD", 70)

_raw_origins = os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
CORS_ORIGINS: list[str] = [
    origin.strip() for origin in _raw_origins.split(",") if origin.strip()
]
