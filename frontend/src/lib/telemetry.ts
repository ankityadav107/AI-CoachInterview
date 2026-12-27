import { getAccessToken } from "@/lib/auth";

export type TelemetryLevel = "info" | "warn" | "error";

export interface TelemetryOptions {
  route?: string;
  interviewId?: string;
  requestId?: string;
  statusCode?: number;
  metadata?: Record<string, unknown>;
  force?: boolean;
}

interface TelemetryPayload {
  level: TelemetryLevel;
  event: string;
  action: string;
  route?: string;
  interview_id?: string;
  request_id?: string;
  status_code?: number;
  message: string;
  stack?: string;
  metadata?: Record<string, unknown>;
}

export function createRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function getTelemetryBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";
  return configured.replace(/\/+$/, "");
}

function getCurrentRoute(): string | undefined {
  if (typeof window === "undefined") return undefined;
  return `${window.location.pathname}${window.location.search}`.slice(0, 300);
}

function shouldSkipTelemetry(force = false): boolean {
  if (force) return false;
  return process.env.NODE_ENV === "test";
}

function serializeError(error: unknown): { message: string; stack?: string } {
  if (error instanceof Error) {
    return {
      message: (error.message || error.name || "Unknown client error").slice(0, 2000),
      stack: error.stack ? error.stack.slice(0, 4000) : undefined,
    };
  }
  if (typeof error === "string") {
    return { message: error.slice(0, 2000) };
  }
  try {
    return { message: JSON.stringify(error).slice(0, 2000) || "Unknown client error" };
  } catch {
    return { message: "Unknown non-serializable client error" };
  }
}

export function sendTelemetry(payload: TelemetryPayload, force = false): void {
  if (shouldSkipTelemetry(force)) return;
  if (typeof fetch !== "function") return;

  const endpoint = `${getTelemetryBaseUrl()}/api/telemetry/log`;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (payload.request_id) {
    headers["X-Request-ID"] = payload.request_id;
  }
  const token = getAccessToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  try {
    void fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {
      // Never throw or recursively report failures from the telemetry sink itself
    });
  } catch {
    // Ignore synchronous dispatch failures
  }
}

export function logAction(
  action: string,
  message: string,
  options: TelemetryOptions = {}
): void {
  sendTelemetry(
    {
      level: "info",
      event: "ui_action",
      action: action.slice(0, 100),
      route: (options.route ?? getCurrentRoute())?.slice(0, 300),
      interview_id: options.interviewId?.slice(0, 128),
      request_id: options.requestId?.slice(0, 64),
      status_code: options.statusCode,
      message: message.slice(0, 2000),
      metadata: options.metadata,
    },
    options.force
  );
}

export function logClientError(
  event: string,
  action: string,
  error: unknown,
  options: TelemetryOptions = {}
): void {
  const { message, stack } = serializeError(error);
  sendTelemetry(
    {
      level: "error",
      event: event.slice(0, 100),
      action: action.slice(0, 100),
      route: (options.route ?? getCurrentRoute())?.slice(0, 300),
      interview_id: options.interviewId?.slice(0, 128),
      request_id: options.requestId?.slice(0, 64),
      status_code: options.statusCode,
      message,
      stack,
      metadata: options.metadata,
    },
    options.force
  );
}
