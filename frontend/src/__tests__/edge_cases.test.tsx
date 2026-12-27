import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { saveStoredReport, saveStoredSession } from "@/lib/constants";
import { saveAuthState } from "@/lib/auth";
import { AuthProvider } from "@/context/AuthContext";
import HomePage from "@/app/page";
import InterviewRoomPage from "@/app/interview/[id]/page";
import ReportPage from "@/app/report/[id]/page";

const pushMock = vi.fn();
const SESSION_ID = "55555555-5555-4555-8555-555555555555";

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: SESSION_ID }),
  usePathname: () => "/",
  useRouter: () => ({ push: pushMock, replace: vi.fn() }),
}));

describe("Landing, Interview Room, and Report edge cases, XSS safety, and accessibility", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    pushMock.mockReset();
    window.sessionStorage.clear();
    window.localStorage.clear();
    saveAuthState({
      access_token: "test-token",
      token_type: "bearer",
      expires_in: 3600,
      user: {
        id: "user-1",
        name: "Test User",
        email: "test@example.com",
        created_at: "2026-12-27T00:00:00Z",
      },
    });
  });

  it("pre-selects topic in InterviewSetupCard when clicking a TopicPreviewGrid pill", async () => {
    const user = userEvent.setup();
    render(
      <AuthProvider revalidateOnMount={false}>
        <HomePage />
      </AuthProvider>
    );

    await user.click(screen.getByRole("button", { name: "PostgreSQL" }));
    expect(screen.getByRole("combobox")).toHaveTextContent("PostgreSQL");
  });

  it("hydrates InterviewRoomPage from GET /api/interview/{id} when sessionStorage is empty and renders AI text safely against XSS", async () => {
    const xssPayload = "<script>window.__xssExecuted=true</script><img src=x onerror=alert(1) /> Explain ACID.";

    vi.spyOn(global, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          interview_id: SESSION_ID,
          topic: "PostgreSQL",
          difficulty: "Medium",
          status: "active",
          messages: [{ role: "assistant", content: xssPayload }],
          question_count: 1,
          max_questions: 8,
          max_duration_seconds: 1800,
          started_at: new Date().toISOString(),
          elapsed_seconds: 5,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const { container } = render(
      <AuthProvider revalidateOnMount={false}>
        <InterviewRoomPage />
      </AuthProvider>
    );

    expect(await screen.findByText(/Explain ACID\./)).toBeInTheDocument();
    // Script and img tags must NOT be injected as executable DOM elements
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect((window as unknown as Record<string, unknown>).__xssExecuted).toBeUndefined();
  });

  it("displays Interview Session Unavailable when backend returns 404", async () => {
    vi.spyOn(global, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: "Interview session not found." }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      })
    );

    render(
      <AuthProvider revalidateOnMount={false}>
        <InterviewRoomPage />
      </AuthProvider>
    );

    expect(await screen.findByText(/interview session unavailable/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /start a new interview/i })).toHaveAttribute("href", "/");
  });

  it("supports Escape dismissal and confirmation in EndInterviewDialog, plus Ctrl+Enter submission", async () => {
    const user = userEvent.setup();
    saveStoredSession({
      interview_id: SESSION_ID,
      topic: "FastAPI",
      difficulty: "Easy",
      status: "active",
      messages: [{ id: "m1", role: "assistant", content: "What is Pydantic?" }],
      question_count: 1,
      max_questions: 8,
      max_duration_seconds: 1800,
      started_at: new Date().toISOString(),
    });

    const fetchSpy = vi
      .spyOn(global, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            interview_id: SESSION_ID,
            message: "Next question: how does Depends work?",
            is_complete: false,
            status: "active",
            question_count: 2,
            max_questions: 8,
            elapsed_seconds: 12,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            interview_id: SESSION_ID,
            status: "completed",
            elapsed_seconds: 18,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    render(
      <AuthProvider revalidateOnMount={false}>
        <InterviewRoomPage />
      </AuthProvider>
    );

    const textarea = await screen.findByLabelText(/your answer/i);
    await user.type(textarea, "Pydantic validates data via type hints.");
    await user.keyboard("{Control>}{Enter}{/Control}");

    expect(await screen.findByText(/how does Depends work/i)).toBeInTheDocument();

    // Open End Interview dialog and cancel with Escape
    await user.click(screen.getByRole("button", { name: /end interview/i }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Open again and confirm
    await user.click(screen.getByRole("button", { name: /end interview/i }));
    await user.click(screen.getByRole("button", { name: /end & finish/i }));

    await waitFor(() => {
      expect(screen.getByText(/interview complete/i)).toBeInTheDocument();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("uses cached report without calling generate endpoint and toggles transcript review", async () => {
    const user = userEvent.setup();
    saveStoredSession({
      interview_id: SESSION_ID,
      topic: "Next.js",
      difficulty: "Medium",
      status: "completed",
      messages: [
        { id: "m1", role: "assistant", content: "Explain App Router." },
        { id: "m2", role: "user", content: "Uses React Server Components by default." },
      ],
      question_count: 1,
      max_questions: 8,
      max_duration_seconds: 1800,
      started_at: "2026-12-27T00:00:00Z",
    });
    saveStoredReport({
      interview_id: SESSION_ID,
      topic: "Next.js",
      difficulty: "Medium",
      score: 76,
      strengths: "Understands RSC defaults.",
      weaknesses: "Missed streaming suspense boundaries.",
      revision_areas: "Suspense, Server Actions, Caching",
      verdict: "Good overall grasp of Next.js 14.",
      recommendation: "Pass",
      performance_category: "Good",
      pass_threshold: 70,
    });

    const fetchSpy = vi.spyOn(global, "fetch");
    render(
      <AuthProvider revalidateOnMount={false}>
        <ReportPage />
      </AuthProvider>
    );

    expect(await screen.findByText("76")).toBeInTheDocument();
    expect(screen.getByText("Good")).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();

    // Toggle transcript review
    await user.click(screen.getByRole("button", { name: /review transcript/i }));
    expect(screen.getByText("Explain App Router.")).toBeInTheDocument();
    expect(screen.getByText("Uses React Server Components by default.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /hide transcript/i }));
    expect(screen.queryByText("Explain App Router.")).not.toBeInTheDocument();
  });

  it("hides Retry Evaluation when session is missing (404) on ReportPage", async () => {
    vi.spyOn(global, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: "Interview session not found." }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      })
    );

    render(
      <AuthProvider revalidateOnMount={false}>
        <ReportPage />
      </AuthProvider>
    );

    expect(await screen.findByText("Interview Session Not Found")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /retry evaluation/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /start another interview/i })).toHaveAttribute("href", "/");
  });
});
