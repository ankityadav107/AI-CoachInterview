from __future__ import annotations

import ipaddress

from fastapi import APIRouter, Depends, Request, status
from fastapi.concurrency import run_in_threadpool

import config

from schemas import (
    AuthTokenResponse,
    LoginRequest,
    LogoutResponse,
    RegisterRequest,
    UserPublic,
)
from services.auth_service import (
    authenticate_user,
    get_current_user,
    get_current_user_with_claims,
    logout_session,
    register_user,
)
from services.auth_store import UserRecord

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _parse_ip(raw_value: str) -> str | None:
    candidate = raw_value.strip()
    if not candidate or len(candidate) > 64:
        return None
    try:
        return str(ipaddress.ip_address(candidate))
    except ValueError:
        return None


def _extract_client_ip(request: Request) -> str:
    trusted_proxies = config.TRUSTED_PROXY_COUNT
    if trusted_proxies > 0:
        forwarded = request.headers.get("x-forwarded-for", "")
        if forwarded:
            hops = [hop.strip() for hop in forwarded.split(",") if hop.strip()]
            if hops:
                target_index = max(0, len(hops) - trusted_proxies)
                parsed_hop = _parse_ip(hops[target_index])
                if parsed_hop is not None:
                    return parsed_hop
                return "unknown"

    if request.client and request.client.host:
        parsed_client = _parse_ip(request.client.host)
        if parsed_client is not None:
            return parsed_client
        # TestClient uses literal host "testclient"
        if request.client.host == "testclient":
            return "testclient"
    return "unknown"


def _to_public_user(user: UserRecord) -> UserPublic:
    return UserPublic(
        id=user.user_id,
        name=user.name,
        email=user.email,
        created_at=user.created_at,
    )


@router.post("/register", response_model=AuthTokenResponse, status_code=status.HTTP_201_CREATED)
async def register(payload: RegisterRequest, request: Request) -> AuthTokenResponse:
    client_ip = _extract_client_ip(request)
    user, token, expires_in = await run_in_threadpool(
        register_user,
        name=payload.name,
        email=payload.email,
        password=payload.password,
        client_ip=client_ip,
    )
    request.state.user_id = user.user_id
    return AuthTokenResponse(
        access_token=token,
        token_type="bearer",
        expires_in=expires_in,
        user=_to_public_user(user),
    )


@router.post("/login", response_model=AuthTokenResponse)
async def login(payload: LoginRequest, request: Request) -> AuthTokenResponse:
    client_ip = _extract_client_ip(request)
    user, token, expires_in = await run_in_threadpool(
        authenticate_user,
        email=payload.email,
        password=payload.password,
        client_ip=client_ip,
    )
    request.state.user_id = user.user_id
    return AuthTokenResponse(
        access_token=token,
        token_type="bearer",
        expires_in=expires_in,
        user=_to_public_user(user),
    )


@router.post("/logout", response_model=LogoutResponse)
async def logout(
    resolved: tuple[UserRecord, dict] = Depends(get_current_user_with_claims),
) -> LogoutResponse:
    user, claims = resolved
    logout_session(jti=str(claims["jti"]), user_id=user.user_id)
    return LogoutResponse(message="Logged out successfully.")


@router.get("/me", response_model=UserPublic)
async def me(current_user: UserRecord = Depends(get_current_user)) -> UserPublic:
    return _to_public_user(current_user)
