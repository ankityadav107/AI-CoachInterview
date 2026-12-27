"use client";

import { useEffect } from "react";
import { logClientError } from "@/lib/telemetry";

export function GlobalErrorMonitor() {
  useEffect(() => {
    function handleWindowError(event: ErrorEvent) {
      logClientError(
        "window_error",
        "global_error_listener",
        event.error ?? event.message ?? "Uncaught window error",
        {
          metadata: {
            filename: event.filename,
            lineno: event.lineno,
            colno: event.colno,
          },
        }
      );
    }

    function handleUnhandledRejection(event: PromiseRejectionEvent) {
      logClientError(
        "unhandled_rejection",
        "global_promise_listener",
        event.reason ?? "Unhandled promise rejection"
      );
    }

    window.addEventListener("error", handleWindowError);
    window.addEventListener("unhandledrejection", handleUnhandledRejection);

    return () => {
      window.removeEventListener("error", handleWindowError);
      window.removeEventListener("unhandledrejection", handleUnhandledRejection);
    };
  }, []);

  return null;
}
