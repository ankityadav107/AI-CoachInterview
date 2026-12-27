from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from uuid import uuid4

import config


@dataclass
class UserRecord:
    user_id: str
    name: str
    email: str
    password_hash: str
    created_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))


@dataclass
class AuthSessionRecord:
    jti: str
    user_id: str
    expires_at: float
    revoked: bool = False
    created_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))


class InMemoryAuthStore:
    """Thread-safe in-memory user & auth-session repository for Feature 1.

    Designed with explicit repository methods so Feature 2 (LevelDB persistence)
    can swap storage cleanly without changing auth_service or router contracts.
    """

    _MAX_SESSIONS = 10_000

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._users_by_id: dict[str, UserRecord] = {}
        self._users_by_email: dict[str, UserRecord] = {}
        self._sessions_by_jti: dict[str, AuthSessionRecord] = {}

    def _prune_expired_sessions_locked(self, now: float) -> None:
        expired_jtis = [
            key
            for key, rec in self._sessions_by_jti.items()
            if rec.expires_at <= now
        ]
        for key in expired_jtis:
            self._sessions_by_jti.pop(key, None)

        while len(self._sessions_by_jti) >= self._MAX_SESSIONS:
            oldest_key = next(iter(self._sessions_by_jti))
            self._sessions_by_jti.pop(oldest_key, None)

    def create_user(self, name: str, email: str, password_hash: str) -> UserRecord | None:
        normalized_email = email.strip().lower()
        with self._lock:
            if normalized_email in self._users_by_email:
                return None
            user = UserRecord(
                user_id=str(uuid4()),
                name=name,
                email=normalized_email,
                password_hash=password_hash,
            )
            self._users_by_id[user.user_id] = user
            self._users_by_email[normalized_email] = user
            return user

    def get_user_by_email(self, email: str) -> UserRecord | None:
        normalized_email = email.strip().lower()
        with self._lock:
            return self._users_by_email.get(normalized_email)

    def get_user_by_id(self, user_id: str) -> UserRecord | None:
        with self._lock:
            return self._users_by_id.get(user_id)

    def create_session(self, jti: str, user_id: str, expires_at: float) -> AuthSessionRecord:
        now = time.time()
        with self._lock:
            if len(self._sessions_by_jti) >= 256:
                self._prune_expired_sessions_locked(now)
            record = AuthSessionRecord(jti=jti, user_id=user_id, expires_at=expires_at)
            self._sessions_by_jti[jti] = record
            return record

    def get_session(self, jti: str) -> AuthSessionRecord | None:
        with self._lock:
            return self._sessions_by_jti.get(jti)

    def revoke_session(self, jti: str) -> bool:
        with self._lock:
            record = self._sessions_by_jti.get(jti)
            if record is None:
                return False
            record.revoked = True
            return True

    def clear(self) -> None:
        with self._lock:
            self._users_by_id.clear()
            self._users_by_email.clear()
            self._sessions_by_jti.clear()


class LoginRateLimiter:
    """Sliding-window in-memory rate limiter with periodic key eviction."""

    _MAX_KEYS = 10_000

    def __init__(
        self,
        max_attempts: int | None = None,
        window_seconds: int | None = None,
    ) -> None:
        self._max_attempts = max_attempts
        self._window_seconds = window_seconds
        self._lock = threading.Lock()
        self._attempts: dict[str, list[float]] = {}
        self._last_sweep: float = 0.0

    def _effective_window(self, window_seconds: int | None = None) -> int:
        if window_seconds is not None:
            return window_seconds
        return (
            self._window_seconds
            if self._window_seconds is not None
            else config.LOGIN_RATE_LIMIT_WINDOW_SECONDS
        )

    def _effective_max_attempts(self, max_attempts: int | None = None) -> int:
        if max_attempts is not None:
            return max_attempts
        return (
            self._max_attempts
            if self._max_attempts is not None
            else config.LOGIN_RATE_LIMIT_MAX_ATTEMPTS
        )

    def _prune_key_locked(self, key: str, now: float, window: int) -> list[float]:
        cutoff = now - window
        kept = [ts for ts in self._attempts.get(key, []) if ts > cutoff]
        if kept:
            self._attempts[key] = kept
        else:
            self._attempts.pop(key, None)
        return kept

    def _sweep_stale_locked(self, now: float, window: int) -> None:
        if len(self._attempts) < 256 and (now - self._last_sweep) < window:
            return
        self._last_sweep = now
        cutoff = now - window
        stale_keys = [
            key
            for key, timestamps in self._attempts.items()
            if not any(ts > cutoff for ts in timestamps)
        ]
        for key in stale_keys:
            self._attempts.pop(key, None)

        while len(self._attempts) >= self._MAX_KEYS:
            oldest_key = next(iter(self._attempts))
            self._attempts.pop(oldest_key, None)

    def is_limited(
        self,
        key: str,
        max_attempts: int | None = None,
        window_seconds: int | None = None,
    ) -> bool:
        now = time.monotonic()
        window = self._effective_window(window_seconds)
        limit = self._effective_max_attempts(max_attempts)
        with self._lock:
            self._sweep_stale_locked(now, window)
            recent = self._prune_key_locked(key, now, window)
            return len(recent) >= limit

    def record_failure(self, key: str, window_seconds: int | None = None) -> None:
        now = time.monotonic()
        window = self._effective_window(window_seconds)
        with self._lock:
            self._sweep_stale_locked(now, window)
            recent = self._prune_key_locked(key, now, window)
            recent.append(now)
            self._attempts[key] = recent

    def reset(self, key: str) -> None:
        with self._lock:
            self._attempts.pop(key, None)

    def clear(self) -> None:
        with self._lock:
            self._attempts.clear()


auth_store = InMemoryAuthStore()
login_rate_limiter = LoginRateLimiter()
register_rate_limiter = LoginRateLimiter()
