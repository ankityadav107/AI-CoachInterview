import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import * as telemetry from "@/lib/telemetry";
import { startInterview } from "@/lib/api";
import { GlobalErrorMonitor } from "@/components/telemetry/GlobalErrorMonitor";
import RouteErrorBoundary from "@/app/error";

describe("Frontend telemetry, error propagation, and error boundary", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("sends structured telemetry payloads when forced and ignores sink errors", async () => {
    const fetchSpy = vi
      .spyOn(global, "fetch")
      .mockRejectedValueOnce(new TypeError("Telemetry endpoint offline"));

    expect(() =>
      telemetry.logAction("test_action", "User clicked button", {
        requestId: "req-1",
        interviewId: "int-1",
        force: true,
      })
    ).not.toThrow();

    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/telemetry\/log$/),
      expect.objectContaining({
        method: "POST",
        keepalive: true,
        headers: expect.objectContaining({
          "Content-Type": "application/json",
          "X-Request-ID": "req-1",
        }),
      })
    );

    const body = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
    expect(body).toMatchObject({
      level: "info",
      event: "ui_action",
      action: "test_action",
      interview_id: "int-1",
      request_id: "req-1",
      message: "User clicked button",
    });
  });

  it("propagates API errors with backend request_id via logClientError", async () => {
    const logErrSpy = vi.spyOn(telemetry, "logClientError").mockImplementation(() => {});

    vi.spyOn(global, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          detail: "Rate limit hit.",
          request_id: "srv-req-429",
        }),
        {
          status: 429,
          headers: {
            "Content-Type": "application/json",
            "X-Request-ID": "srv-req-429",
          },
        }
      )
    );

    await expect(
      startInterview({ topic: "Python", difficulty: "Easy" })
    ).rejects.toMatchObject({
      status: 429,
      retryable: true,
      requestId: "srv-req-429",
      message: "Rate limit hit.",
    });

    expect(logErrSpy).toHaveBeenCalledWith(
      "api_error",
      "/api/interview/start",
      expect.objectContaining({ requestId: "srv-req-429", status: 429 }),
      expect.objectContaining({
        requestId: "srv-req-429",
        statusCode: 429,
      })
    );
  });

  it("captures global window errors and unhandled promise rejections", () => {
    const logErrSpy = vi.spyOn(telemetry, "logClientError").mockImplementation(() => {});

    render(<GlobalErrorMonitor />);

    window.dispatchEvent(
      new ErrorEvent("error", {
        message: "Boom in UI",
        filename: "app.js",
        lineno: 42,
        colno: 7,
      })
    );

    expect(logErrSpy).toHaveBeenCalledWith(
      "window_error",
      "global_error_listener",
      "Boom in UI",
      expect.objectContaining({
        metadata: { filename: "app.js", lineno: 42, colno: 7 },
      })
    );

    const rejectionEvent = new Event("unhandledrejection") as PromiseRejectionEvent;
    Object.defineProperty(rejectionEvent, "reason", {
      value: new Error("Async promise failure"),
    });
    window.dispatchEvent(rejectionEvent);

    expect(logErrSpy).toHaveBeenCalledWith(
      "unhandled_rejection",
      "global_promise_listener",
      expect.objectContaining({ message: "Async promise failure" })
    );
  });

  it("logs route render errors in RouteErrorBoundary and offers recovery controls", async () => {
    const user = userEvent.setup();
    const logErrSpy = vi.spyOn(telemetry, "logClientError").mockImplementation(() => {});
    const resetMock = vi.fn();

    const boom = Object.assign(new Error("Render crash"), { digest: "dig-123" });
    render(<RouteErrorBoundary error={boom} reset={resetMock} />);

    expect(logErrSpy).toHaveBeenCalledWith(
      "react_error_boundary",
      "route_render",
      boom,
      { metadata: { digest: "dig-123" } }
    );

    expect(screen.getByText("Something Went Wrong")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /try again/i }));
    expect(resetMock).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", { name: /back to home/i })).toHaveAttribute("href", "/");
  });
});
