import type {
  EndInterviewRequest,
  EndInterviewResponse,
  GenerateReportRequest,
  InterviewReport,
  InterviewStateResponse,
  SendMessageRequest,
  SendMessageResponse,
  StartInterviewRequest,
  StartInterviewResponse,
} from "@/types/interview";

const DEFAULT_TIMEOUT_MS = 65000;
const HEALTH_TIMEOUT_MS = 60000;

export class ApiClientError extends Error {
  status: number;
  retryable: boolean;

  constructor(message: string, status: number, retryable: boolean) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.retryable = retryable;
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

async function request<T>(
  path: string,
  init: RequestInit = {},
  timeoutMs: number = DEFAULT_TIMEOUT_MS
): Promise<T> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${getApiBaseUrl()}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init.headers || {}),
      },
      signal: controller.signal,
    });

    const contentType = response.headers.get("content-type") || "";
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

    if (!response.ok) {
      const fallback =
        response.status === 404
          ? "The requested interview session was not found."
          : `Request failed with status ${response.status}.`;
      const message = extractErrorMessage(parsedBody, fallback);
      const retryable =
        response.status >= 500 || response.status === 429 || response.status === 408;
      throw new ApiClientError(message, response.status, retryable);
    }

    if (parsedBody === null) {
      throw new ApiClientError(
        "Received an unexpected empty response from the server.",
        response.status,
        true
      );
    }

    return parsedBody as T;
  } catch (error) {
    if (error instanceof ApiClientError) {
      throw error;
    }
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ApiClientError(
        "The request timed out while waiting for the AI interviewer. Please try again.",
        504,
        true
      );
    }
    throw new ApiClientError(
      "Unable to reach the backend server. Ensure the FastAPI server is running and try again.",
      0,
      true
    );
  } finally {
    clearTimeout(timeoutId);
  }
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
    { method: "GET" }
  );
}

export function sendInterviewMessage(
  payload: SendMessageRequest
): Promise<SendMessageResponse> {
  return request<SendMessageResponse>("/api/interview/message", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function endInterview(
  payload: EndInterviewRequest
): Promise<EndInterviewResponse> {
  return request<EndInterviewResponse>("/api/interview/end", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function generateReport(
  payload: GenerateReportRequest
): Promise<InterviewReport> {
  return request<InterviewReport>("/api/report/generate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function checkHealth(): Promise<{ status: string }> {
  return request<{ status: string }>("/health", { method: "GET" }, HEALTH_TIMEOUT_MS);
}

export function warmUpBackend(force = false): void {
  if (!force && process.env.NODE_ENV === "test") {
    return;
  }
  void checkHealth().catch(() => {
    // Ignore background warm-up errors; interactive requests handle errors explicitly.
  });
}
