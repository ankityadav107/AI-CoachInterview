import type {
  AuthTokenResponse,
  AuthUser,
  EndInterviewRequest,
  EndInterviewResponse,
  GenerateReportRequest,
  InterviewReport,
  InterviewStateResponse,
  LoginRequest,
  LogoutResponse,
  RegisterRequest,
  SendMessageRequest,
  SendMessageResponse,
  StartInterviewRequest,
  StartInterviewResponse,
} from "@/types/interview";
import { getAccessToken, notifyUnauthorized } from "@/lib/auth";
import { createRequestId, logClientError } from "@/lib/telemetry";

const DEFAULT_TIMEOUT_MS = 65000;
const HEALTH_TIMEOUT_MS = 60000;

export class ApiClientError extends Error {
  status: number;
  retryable: boolean;
  requestId?: string;

  constructor(
    message: string,
    status: number,
    retryable: boolean,
    requestId?: string
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.retryable = retryable;
    this.requestId = requestId;
  }
}

export function getApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";
  return configured.replace(/\/+$/, "");
}

function extractErrorMessage(payload: unknown, fallback: string): string {
  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    if (typeof record.detail === "string" && record.detail.trim()) {
      return record.detail.trim();
    }
    if (Array.isArray(record.detail) && record.detail.length > 0) {
      const first = record.detail[0] as Record<string, unknown> | undefined;
      if (first && typeof first.msg === "string") {
        return first.msg;
      }
    }
    if (typeof record.message === "string" && record.message.trim()) {
      return record.message.trim();
    }
  }
  return fallback;
}

function extractBodyRequestId(payload: unknown): string | undefined {
  if (payload && typeof payload === "object") {
    const val = (payload as Record<string, unknown>).request_id;
    if (typeof val === "string" && val.trim()) {
      return val.trim();
    }
  }
  return undefined;
}

interface RequestOptions {
  timeoutMs?: number;
  interviewId?: string;
  silentTelemetry?: boolean;
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  options: RequestOptions = {}
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const requestId = createRequestId();

  const token = getAccessToken();

  try {
    const response = await fetch(`${getApiBaseUrl()}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        "X-Request-ID": requestId,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers || {}),
      },
      signal: controller.signal,
    });

    const headerRequestId = response.headers?.get("x-request-id") || undefined;
    const contentType = response.headers?.get("content-type") || "";
    let parsedBody: unknown = null;

    if (contentType.includes("application/json")) {
      parsedBody = await response.json().catch(() => null);
    } else {
      const text = await response.text().catch(() => "");
      if (text) {
        try {
          parsedBody = JSON.parse(text);
        } catch {
          parsedBody = { detail: text };
        }
      }
    }

    const resolvedRequestId =
      extractBodyRequestId(parsedBody) || headerRequestId || requestId;

    if (!response.ok) {
      const skipUnauthorizedRedirect =
        path === "/api/auth/login" ||
        path === "/api/auth/register" ||
        path === "/api/auth/logout";
      if (response.status === 401 && !skipUnauthorizedRedirect) {
        notifyUnauthorized("expired");
      }
      const fallback =
        response.status === 404
          ? path.startsWith("/api/interview") || path.startsWith("/api/report")
            ? "The requested interview session was not found."
            : "The requested resource was not found."
          : `Request failed with status ${response.status}.`;
      const message = extractErrorMessage(parsedBody, fallback);
      const retryable =
        response.status >= 500 || response.status === 429 || response.status === 408;
      throw new ApiClientError(
        message,
        response.status,
        retryable,
        resolvedRequestId
      );
    }

    if (parsedBody === null) {
      throw new ApiClientError(
        "Received an unexpected empty response from the server.",
        response.status,
        true,
        resolvedRequestId
      );
    }

    return parsedBody as T;
  } catch (error) {
    let normalizedError: ApiClientError;
    if (error instanceof ApiClientError) {
      normalizedError = error;
    } else if (error instanceof DOMException && error.name === "AbortError") {
      normalizedError = new ApiClientError(
        "The request timed out while waiting for the AI interviewer. Please try again.",
        504,
        true,
        requestId
      );
    } else {
      normalizedError = new ApiClientError(
        "Unable to reach the backend server. Ensure the FastAPI server is running and try again.",
        0,
        true,
        requestId
      );
    }

    if (!options.silentTelemetry) {
      logClientError("api_error", path, normalizedError, {
        requestId: normalizedError.requestId,
        statusCode: normalizedError.status,
        interviewId: options.interviewId,
        metadata: {
          method: init.method ?? "GET",
          retryable: normalizedError.retryable,
        },
      });
    }

    throw normalizedError;
  } finally {
    clearTimeout(timeoutId);
  }
}

export function registerUser(
  payload: RegisterRequest
): Promise<AuthTokenResponse> {
  return request<AuthTokenResponse>("/api/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function loginUser(payload: LoginRequest): Promise<AuthTokenResponse> {
  return request<AuthTokenResponse>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function logoutUser(): Promise<LogoutResponse> {
  return request<LogoutResponse>("/api/auth/logout", {
    method: "POST",
  });
}

export function getCurrentUser(): Promise<AuthUser> {
  return request<AuthUser>("/api/auth/me", {
    method: "GET",
  });
}

export function startInterview(
  payload: StartInterviewRequest
): Promise<StartInterviewResponse> {
  return request<StartInterviewResponse>("/api/interview/start", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getInterviewState(
  interviewId: string
): Promise<InterviewStateResponse> {
  return request<InterviewStateResponse>(
    `/api/interview/${encodeURIComponent(interviewId)}`,
    { method: "GET" },
    { interviewId }
  );
}

export function sendInterviewMessage(
  payload: SendMessageRequest
): Promise<SendMessageResponse> {
  return request<SendMessageResponse>(
    "/api/interview/message",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    { interviewId: payload.interview_id }
  );
}

export function endInterview(
  payload: EndInterviewRequest
): Promise<EndInterviewResponse> {
  return request<EndInterviewResponse>(
    "/api/interview/end",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    { interviewId: payload.interview_id }
  );
}

export function generateReport(
  payload: GenerateReportRequest
): Promise<InterviewReport> {
  return request<InterviewReport>(
    "/api/report/generate",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    { interviewId: payload.interview_id }
  );
}

export function checkHealth(silentTelemetry = false): Promise<{ status: string }> {
  return request<{ status: string }>(
    "/health",
    { method: "GET" },
    { timeoutMs: HEALTH_TIMEOUT_MS, silentTelemetry }
  );
}

export function warmUpBackend(force = false): void {
  if (!force && process.env.NODE_ENV === "test") {
    return;
  }
  void checkHealth(true).catch(() => {
    // Ignore background warm-up errors; interactive requests handle errors explicitly.
  });
}
