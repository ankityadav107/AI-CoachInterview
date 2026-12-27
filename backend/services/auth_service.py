from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time
from typing import Any
from uuid import uuid4

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

import config
from services.auth_store import (
    UserRecord,
    auth_store,
    login_rate_limiter,
    register_rate_limiter,
)
from services.session_store import InterviewSession, session_store
from services.telemetry import log_event, user_id_ctx

_bearer_scheme = HTTPBearer(auto_error=False)

_SCRYPT_N = 16384
_SCRYPT_R = 8
_SCRYPT_P = 1
_SCRYPT_DKLEN = 32
_SCRYPT_MAXMEM = 32 * 1024 * 1024

# Dummy hash precomputed so unknown-email login performs equivalent scrypt work.
_DUMMY_SALT = b"ai_coach_dummy16"
_DUMMY_HASH_B64 = base64.b64encode(
    hashlib.scrypt(
        b"dummy_password_for_timing_equalization",
        salt=_DUMMY_SALT,
        n=_SCRYPT_N,
        r=_SCRYPT_R,
        p=_SCRYPT_P,
        dklen=_SCRYPT_DKLEN,
        maxmem=_SCRYPT_MAXMEM,
    )
).decode("ascii")
_DUMMY_STORED_HASH = f"scrypt${_SCRYPT_N}${_SCRYPT_R}${_SCRYPT_P}${base64.b64encode(_DUMMY_SALT).decode('ascii')}${_DUMMY_HASH_B64}"


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(encoded: str) -> bytes:
    padding = "=" * (-len(encoded) % 4)
    return base64.urlsafe_b64decode(f"{encoded}{padding}".encode("ascii"))


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=_SCRYPT_N,
        r=_SCRYPT_R,
        p=_SCRYPT_P,
        dklen=_SCRYPT_DKLEN,
        maxmem=_SCRYPT_MAXMEM,
    )
    salt_b64 = base64.b64encode(salt).decode("ascii")
    digest_b64 = base64.b64encode(digest).decode("ascii")
    return f"scrypt${_SCRYPT_N}${_SCRYPT_R}${_SCRYPT_P}${salt_b64}${digest_b64}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        algo, n_str, r_str, p_str, salt_b64, expected_b64 = stored_hash.split("$")
        if algo != "scrypt":
            return False
        n = int(n_str)
        r = int(r_str)
        p = int(p_str)
        salt = base64.b64decode(salt_b64.encode("ascii"))
        expected = base64.b64decode(expected_b64.encode("ascii"))
        computed = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=n,
            r=r,
            p=p,
            dklen=len(expected),
            maxmem=_SCRYPT_MAXMEM,
        )
        return hmac.compare_digest(computed, expected)
    except Exception:
        return False


def create_access_token(user_id: str, ttl_seconds: int | None = None) -> tuple[str, str, int]:
    ttl = ttl_seconds if ttl_seconds is not None else config.AUTH_TOKEN_TTL_SECONDS
    now = int(time.time())
    exp = now + ttl
    jti = str(uuid4())

    header = {"alg": "HS256", "typ": "JWT"}
    payload = {"sub": user_id, "jti": jti, "iat": now, "exp": exp}

    header_segment = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    payload_segment = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{header_segment}.{payload_segment}".encode("ascii")

    sig = hmac.new(
        config.AUTH_SECRET_KEY.encode("utf-8"),
        signing_input,
        hashlib.sha256,
    ).digest()
    token = f"{header_segment}.{payload_segment}.{_b64url_encode(sig)}"

    auth_store.create_session(jti=jti, user_id=user_id, expires_at=float(exp))
    return token, jti, ttl


_MAX_TOKEN_LENGTH = 4096


def decode_and_verify_token(token: str) -> dict[str, Any]:
    if not token or len(token) > _MAX_TOKEN_LENGTH or not token.isascii():
        raise ValueError("Malformed access token.")

    parts = token.split(".")
    if len(parts) != 3:
        raise ValueError("Malformed access token.")

    header_segment, payload_segment, sig_segment = parts
    try:
        signing_input = f"{header_segment}.{payload_segment}".encode("ascii")
    except UnicodeEncodeError as exc:
        raise ValueError("Malformed access token.") from exc

    expected_sig = hmac.new(
        config.AUTH_SECRET_KEY.encode("utf-8"),
        signing_input,
        hashlib.sha256,
    ).digest()

    try:
        provided_sig = _b64url_decode(sig_segment)
    except Exception as exc:
        raise ValueError("Invalid token signature encoding.") from exc

    if not hmac.compare_digest(expected_sig, provided_sig):
        raise ValueError("Invalid token signature.")

    try:
        header = json.loads(_b64url_decode(header_segment).decode("utf-8"))
        payload = json.loads(_b64url_decode(payload_segment).decode("utf-8"))
    except Exception as exc:
        raise ValueError("Invalid token payload.") from exc

    if not isinstance(header, dict) or header.get("alg") != "HS256":
        raise ValueError("Unsupported token algorithm.")
    if not isinstance(payload, dict):
        raise ValueError("Invalid token claims.")

    exp = payload.get("exp")
    sub = payload.get("sub")
    jti = payload.get("jti")
    if (
        isinstance(exp, bool)
        or not isinstance(exp, (int, float))
        or not isinstance(sub, str)
        or not isinstance(jti, str)
    ):
        raise ValueError("Missing required token claims.")

    now = time.time()
    if now >= float(exp):
        raise ValueError("Token has expired.")

    session = auth_store.get_session(jti)
    if (
        session is None
        or session.revoked
        or session.user_id != sub
        or now >= session.expires_at
    ):
        raise ValueError("Session has been revoked or is no longer active.")

    return payload


def register_user(
    name: str,
    email: str,
    password: str,
    client_ip: str = "unknown",
) -> tuple[UserRecord, str, int]:
    reg_key = f"register:{client_ip}"
    if register_rate_limiter.is_limited(
        reg_key,
        max_attempts=config.REGISTER_RATE_LIMIT_MAX_ATTEMPTS,
        window_seconds=config.REGISTER_RATE_LIMIT_WINDOW_SECONDS,
    ):
        log_event(
            level="warning",
            event="auth_register_rate_limited",
            action="register",
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            message="Registration rate limit exceeded",
        )
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many registration attempts. Please wait a minute and try again.",
        )

    register_rate_limiter.record_failure(
        reg_key,
        window_seconds=config.REGISTER_RATE_LIMIT_WINDOW_SECONDS,
    )
    password_hash = hash_password(password)
    user = auth_store.create_user(name=name, email=email, password_hash=password_hash)
    if user is None:
        log_event(
            level="warning",
            event="auth_duplicate_registration",
            action="register",
            status_code=status.HTTP_409_CONFLICT,
            message="Attempted duplicate registration for existing email",
        )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    token, _jti, expires_in = create_access_token(user.user_id)
    log_event(
        event="auth_user_registered",
        action="register",
        user_id=user.user_id,
        status_code=status.HTTP_201_CREATED,
        message="Registered new user account",
    )
    return user, token, expires_in


def authenticate_user(
    email: str, password: str, client_ip: str
) -> tuple[UserRecord, str, int]:
    normalized_email = email.strip().lower()
    ip_email_key = f"ip_email:{client_ip}:{normalized_email}"
    email_key = f"email:{normalized_email}"

    if login_rate_limiter.is_limited(
        ip_email_key,
        max_attempts=config.LOGIN_RATE_LIMIT_MAX_ATTEMPTS,
        window_seconds=config.LOGIN_RATE_LIMIT_WINDOW_SECONDS,
    ) or login_rate_limiter.is_limited(
        email_key,
        max_attempts=config.LOGIN_RATE_LIMIT_EMAIL_MAX_ATTEMPTS,
        window_seconds=config.LOGIN_RATE_LIMIT_WINDOW_SECONDS,
    ):
        log_event(
            level="warning",
            event="auth_login_rate_limited",
            action="login",
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            message="Login rate limit exceeded",
        )
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed login attempts. Please wait a minute and try again.",
        )

    user = auth_store.get_user_by_email(normalized_email)
    if user is None:
        # Equalize response timing on unknown email
        verify_password(password, _DUMMY_STORED_HASH)
        login_rate_limiter.record_failure(
            ip_email_key, window_seconds=config.LOGIN_RATE_LIMIT_WINDOW_SECONDS
        )
        login_rate_limiter.record_failure(
            email_key, window_seconds=config.LOGIN_RATE_LIMIT_WINDOW_SECONDS
        )
        log_event(
            level="warning",
            event="auth_login_failed",
            action="login",
            status_code=status.HTTP_401_UNAUTHORIZED,
            message="Login failed due to invalid credentials",
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    if not verify_password(password, user.password_hash):
        login_rate_limiter.record_failure(
            ip_email_key, window_seconds=config.LOGIN_RATE_LIMIT_WINDOW_SECONDS
        )
        login_rate_limiter.record_failure(
            email_key, window_seconds=config.LOGIN_RATE_LIMIT_WINDOW_SECONDS
        )
        log_event(
            level="warning",
            event="auth_login_failed",
            action="login",
            user_id=user.user_id,
            status_code=status.HTTP_401_UNAUTHORIZED,
            message="Login failed due to invalid password",
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    login_rate_limiter.reset(ip_email_key)
    login_rate_limiter.reset(email_key)
    token, _jti, expires_in = create_access_token(user.user_id)
    log_event(
        event="auth_user_logged_in",
        action="login",
        user_id=user.user_id,
        status_code=status.HTTP_200_OK,
        message="User authenticated successfully",
    )
    return user, token, expires_in


def resolve_user_from_token(token: str) -> tuple[UserRecord, dict[str, Any]]:
    try:
        payload = decode_and_verify_token(token)
    except ValueError as exc:
        reason = str(exc)
        detail = (
            "Your session has expired. Please log in again."
            if "expired" in reason.lower()
            else "Invalid or inactive authentication session."
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=detail,
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    user = auth_store.get_user_by_id(str(payload["sub"]))
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authenticated user account no longer exists.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user, payload


async def get_current_user_with_claims(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
) -> tuple[UserRecord, dict[str, Any]]:
    if credentials is None or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        log_event(
            level="warning",
            event="auth_missing_credentials",
            action="authorize",
            status_code=status.HTTP_401_UNAUTHORIZED,
            message="Missing or invalid Authorization Bearer header",
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please sign in.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user, payload = resolve_user_from_token(credentials.credentials)
    request.state.user_id = user.user_id
    user_id_ctx.set(user.user_id)
    return user, payload


async def get_current_user(
    resolved: tuple[UserRecord, dict[str, Any]] = Depends(get_current_user_with_claims),
) -> UserRecord:
    return resolved[0]


async def get_optional_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
) -> UserRecord | None:
    if credentials is None or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        return None
    try:
        user, _payload = resolve_user_from_token(credentials.credentials)
        request.state.user_id = user.user_id
        user_id_ctx.set(user.user_id)
        return user
    except HTTPException:
        return None


def logout_session(jti: str, user_id: str) -> None:
    auth_store.revoke_session(jti)
    log_event(
        event="auth_user_logged_out",
        action="logout",
        user_id=user_id,
        status_code=status.HTTP_200_OK,
        message="User session revoked",
    )


def get_owned_session(
    interview_id: str,
    current_user: UserRecord,
    action: str,
) -> InterviewSession:
    """Return an interview session only if it belongs to current_user."""
    session = session_store.get_session(interview_id)
    if session is None:
        log_event(
            level="warning",
            event="interview_not_found",
            action=action,
            interview_id=interview_id,
            user_id=current_user.user_id,
            status_code=status.HTTP_404_NOT_FOUND,
            message="Interview session not found",
        )
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Interview session not found.",
        )

    if session.user_id != current_user.user_id:
        log_event(
            level="warning",
            event="unauthorized_session_access",
            action=action,
            interview_id=interview_id,
            user_id=current_user.user_id,
            status_code=status.HTTP_403_FORBIDDEN,
            message="Blocked cross-user access to interview session",
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to access this interview session.",
        )

    return session
