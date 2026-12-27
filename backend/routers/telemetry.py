from __future__ import annotations

from fastapi import APIRouter, Depends, status

from schemas import FrontendLogPayload, FrontendLogResponse
from services.auth_service import get_optional_user
from services.auth_store import UserRecord
from services.telemetry import log_event, request_id_ctx

router = APIRouter(prefix="/api/telemetry", tags=["telemetry"])


@router.post("/log", response_model=FrontendLogResponse, status_code=status.HTTP_202_ACCEPTED)
async def ingest_frontend_log(
    payload: FrontendLogPayload,
    current_user: UserRecord | None = Depends(get_optional_user),
) -> FrontendLogResponse:
    resolved_request_id = payload.request_id or request_id_ctx.get()
    log_event(
        level=payload.level,
        source="frontend",
        event=payload.event,
        action=payload.action,
        route=payload.route,
        interview_id=payload.interview_id,
        request_id=resolved_request_id,
        user_id=current_user.user_id if current_user else None,
        status_code=payload.status_code,
        message=payload.message,
        details=payload.metadata,
        stack=payload.stack,
    )
    return FrontendLogResponse(accepted=True, request_id=resolved_request_id)
