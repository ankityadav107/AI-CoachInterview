from __future__ import annotations

import re
import time
from uuid import uuid4

from fastapi import FastAPI, Request, status
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from config import AUTH_EPHEMERAL_SECRET_USED, CORS_ORIGIN_REGEX, CORS_ORIGINS
from routers.auth import router as auth_router
from routers.interview import router as interview_router
from routers.report import router as report_router
from routers.telemetry import router as telemetry_router
from schemas import HealthResponse
from services.telemetry import configure_logging, log_event, request_id_ctx, user_id_ctx

configure_logging()
if AUTH_EPHEMERAL_SECRET_USED:
    log_event(
        level="warning",
        event="auth_ephemeral_secret",
        action="startup",
        message="AUTH_SECRET_KEY is not configured; using ephemeral per-process secret.",
    )

app = FastAPI(title="AI Interview Coach API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_origin_regex=CORS_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Request-ID"],
)


def _resolve_request_id(request: Request) -> str:
    existing = getattr(request.state, "request_id", None)
    if existing:
        return str(existing)
    raw = request.headers.get("x-request-id", "").strip()
    sanitized = re.sub(r"[^A-Za-z0-9._-]", "", raw)[:64]
    req_id = sanitized or str(uuid4())
    request.state.request_id = req_id
    return req_id


@app.middleware("http")
async def request_logging_middleware(request: Request, call_next):
    req_id = _resolve_request_id(request)
    token = request_id_ctx.set(req_id)
    user_token = user_id_ctx.set(None)
    start_time = time.perf_counter()

    try:
        response = await call_next(request)
    finally:
        captured_user_id = getattr(request.state, "user_id", None) or user_id_ctx.get()
        user_id_ctx.reset(user_token)
        request_id_ctx.reset(token)

    duration_ms = int((time.perf_counter() - start_time) * 1000)
    response.headers["X-Request-ID"] = req_id

    path = request.url.path
    status_code = response.status_code

    if path == "/api/telemetry/log" and status_code < 400:
        log_level = "debug"
    elif status_code >= 500:
        log_level = "error"
    elif status_code >= 400:
        log_level = "warning"
    else:
        log_level = "info"

    log_event(
        level=log_level,
        source="backend",
        event="http_request_completed",
        action=f"{request.method} {path}",
        route=path,
        request_id=req_id,
        user_id=captured_user_id,
        status_code=status_code,
        duration_ms=duration_ms,
        message=f"{request.method} {path} -> {status_code} ({duration_ms}ms)",
    )
    return response


app.include_router(auth_router)
app.include_router(interview_router)
app.include_router(report_router)
app.include_router(telemetry_router)


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
    req_id = _resolve_request_id(request)
    log_event(
        level="error" if exc.status_code >= 500 else "warning",
        source="backend",
        event="http_error",
        action=f"{request.method} {request.url.path}",
        route=request.url.path,
        request_id=req_id,
        status_code=exc.status_code,
        message=str(exc.detail),
    )
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.detail, "request_id": req_id},
        headers={"X-Request-ID": req_id},
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    req_id = _resolve_request_id(request)
    errors = jsonable_encoder(exc.errors())
    log_event(
        level="warning",
        source="backend",
        event="validation_error",
        action=f"{request.method} {request.url.path}",
        route=request.url.path,
        request_id=req_id,
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        message="Request validation failed",
        details={"error_count": len(errors)},
    )
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        content={"detail": errors, "request_id": req_id},
        headers={"X-Request-ID": req_id},
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    req_id = _resolve_request_id(request)
    log_event(
        level="error",
        source="backend",
        event="unhandled_exception",
        action=f"{request.method} {request.url.path}",
        route=request.url.path,
        request_id=req_id,
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        message=f"Unhandled server exception: {type(exc).__name__}",
        exc_info=exc,
    )
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={"detail": "An unexpected internal error occurred.", "request_id": req_id},
        headers={"X-Request-ID": req_id},
    )


@app.get("/")
def read_root() -> dict[str, str]:
    return {"message": "AI Interview Coach API"}


@app.get("/health", response_model=HealthResponse)
def health_check() -> HealthResponse:
    return HealthResponse(status="ok")
