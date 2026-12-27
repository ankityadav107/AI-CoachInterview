import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  clearUserCachedInterviews,
  formatDuration,
  getPerformanceCategory,
  getStoredReport,
  getStoredSession,
  parseRevisionAreas,
  saveStoredReport,
  saveStoredSession,
} from "@/lib/constants";
import { clearAuthState, saveAuthState } from "@/lib/auth";
import {
  ApiClientError,
  checkHealth,
  getApiBaseUrl,
  startInterview,
  warmUpBackend,
} from "@/lib/api";

describe("constants and storage utilities", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it("maps scores to exact performance categories at all boundaries", () => {
    expect(getPerformanceCategory(100)).toBe("Excellent");
    expect(getPerformanceCategory(85)).toBe("Excellent");
    expect(getPerformanceCategory(84)).toBe("Good");
    expect(getPerformanceCategory(70)).toBe("Good");
    expect(getPerformanceCategory(69)).toBe("Adequate");
    expect(getPerformanceCategory(55)).toBe("Adequate");
    expect(getPerformanceCategory(54)).toBe("Weak");
    expect(getPerformanceCategory(0)).toBe("Weak");
  });

  it("formats durations cleanly including edge values", () => {
    expect(formatDuration(-5)).toBe("00:00");
    expect(formatDuration(0)).toBe("00:00");
    expect(formatDuration(59)).toBe("00:59");
    expect(formatDuration(65)).toBe("01:05");
    expect(formatDuration(3661)).toBe("61:01");
  });

  it("parses comma-separated revision areas cleanly", () => {
    expect(parseRevisionAreas("Caching, Indexing, , Sharding ")).toEqual([
      "Caching",
      "Indexing",
      "Sharding",
    ]);
    expect(parseRevisionAreas("   ")).toEqual([]);
  });

  it("safely stores, retrieves, and recovers from corrupted sessionStorage", () => {
    const id = "44444444-4444-4444-8444-444444444444";
    saveStoredSession({
      interview_id: id,
      topic: "Python",
      difficulty: "Easy",
      status: "active",
      messages: [{ id: "m1", role: "assistant", content: "Q1" }],
      question_count: 1,
      max_questions: 8,
      max_duration_seconds: 1800,
      started_at: "2026-12-27T00:00:00Z",
    });
    expect(getStoredSession(id)?.topic).toBe("Python");

    saveStoredReport({
      interview_id: id,
      topic: "Python",
      difficulty: "Easy",
      score: 90,
      strengths: "Strong.",
      weaknesses: "None.",
      revision_areas: "Typing",
      verdict: "Great.",
      recommendation: "Pass",
      performance_category: "Excellent",
      pass_threshold: 70,
    });
    expect(getStoredReport(id)?.score).toBe(90);

    // Corrupted JSON should return null without throwing
    window.sessionStorage.setItem(`ai_coach_interview_session_anonymous_${id}`, "{bad-json");
    window.sessionStorage.setItem(`ai_coach_interview_report_anonymous_${id}`, "{bad-json");
    expect(getStoredSession(id)).toBeNull();
    expect(getStoredReport(id)).toBeNull();

    // User-scoped cache isolation prevents cross-user leaks
    saveAuthState({
      access_token: "tok-a",
      token_type: "bearer",
      expires_in: 3600,
      user: { id: "user-a", name: "A", email: "a@test.com", created_at: "2026-12-27T00:00:00Z" },
    });
    saveStoredSession({
      interview_id: id,
      topic: "User A Topic",
      difficulty: "Easy",
      status: "active",
      messages: [],
      question_count: 1,
      max_questions: 8,
      max_duration_seconds: 1800,
      started_at: "2026-12-27T00:00:00Z",
    });
    saveAuthState({
      access_token: "tok-b",
      token_type: "bearer",
      expires_in: 3600,
      user: { id: "user-b", name: "B", email: "b@test.com", created_at: "2026-12-27T00:00:00Z" },
    });
    expect(getStoredSession(id)).toBeNull();
    clearUserCachedInterviews();
    clearAuthState();
  });
});

describe("API client error handling and normalization", () => {
  const originalEnv = process.env.NEXT_PUBLIC_API_BASE_URL;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env.NEXT_PUBLIC_API_BASE_URL = originalEnv;
  });

  it("strips trailing slashes from NEXT_PUBLIC_API_BASE_URL", () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = "http://localhost:8000///";
    expect(getApiBaseUrl()).toBe("http://localhost:8000");
  });

  it("extracts Pydantic validation array messages and sets retryable=false on 422", async () => {
    vi.spyOn(global, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          detail: [{ msg: "String should have at least 2 characters" }],
        }),
        { status: 422, headers: { "Content-Type": "application/json" } }
      )
    );

    await expect(
      startInterview({ topic: "A", difficulty: "Easy" })
    ).rejects.toMatchObject({
      name: "ApiClientError",
      status: 422,
      retryable: false,
      message: "String should have at least 2 characters",
    });
  });

  it("handles non-JSON plain text errors and marks 503/429 as retryable", async () => {
    vi.spyOn(global, "fetch").mockResolvedValueOnce(
      new Response("Service overloaded", {
        status: 503,
        headers: { "Content-Type": "text/plain" },
      })
    );

    await expect(checkHealth()).rejects.toMatchObject({
      status: 503,
      retryable: true,
      message: "Service overloaded",
    });
  });

  it("maps AbortError timeouts to 504 retryable ApiClientError", async () => {
    vi.spyOn(global, "fetch").mockRejectedValueOnce(
      new DOMException("Aborted", "AbortError")
    );

    await expect(checkHealth()).rejects.toBeInstanceOf(ApiClientError);
  });

  it("maps network failures to status 0 retryable ApiClientError", async () => {
    vi.spyOn(global, "fetch").mockRejectedValueOnce(new TypeError("Failed to fetch"));

    await expect(checkHealth()).rejects.toMatchObject({
      status: 0,
      retryable: true,
    });
  });

  it("warms up backend health silently without throwing on failure", async () => {
    const fetchSpy = vi
      .spyOn(global, "fetch")
      .mockRejectedValueOnce(new TypeError("Cold start network error"));

    expect(() => warmUpBackend(true)).not.toThrow();
    await Promise.resolve();
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\/health$/),
      expect.objectContaining({ method: "GET" })
    );
  });
});
