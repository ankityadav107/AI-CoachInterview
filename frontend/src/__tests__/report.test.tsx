import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { saveAuthState } from "@/lib/auth";
import { AuthProvider } from "@/context/AuthContext";
import ReportPage from "@/app/report/[id]/page";

const REPORT_INTERVIEW_ID = "33333333-3333-4333-8333-333333333333";

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: REPORT_INTERVIEW_ID }),
  usePathname: () => `/report/${REPORT_INTERVIEW_ID}`,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

describe("ReportPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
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

  it("renders score, performance category, pass badge, and revision areas", async () => {
    vi.spyOn(global, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            interview_id: REPORT_INTERVIEW_ID,
            topic: "System Design",
            difficulty: "Hard",
            score: 88,
            strengths: "Clear explanation of consistent hashing and partitioning.",
            weaknesses: "Could elaborate more on multi-region failover latency.",
            revision_areas: "Consistent hashing, Quorum reads, Read replicas",
            verdict: "Strong senior-level system design thinking.",
            recommendation: "Pass",
            performance_category: "Excellent",
            pass_threshold: 70,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            interview_id: REPORT_INTERVIEW_ID,
            topic: "System Design",
            difficulty: "Hard",
            status: "completed",
            messages: [
              { role: "assistant", content: "Explain consistent hashing." },
              { role: "user", content: "It maps keys and nodes onto a ring." },
            ],
            question_count: 1,
            max_questions: 8,
            max_duration_seconds: 1800,
            started_at: "2026-12-27T00:00:00Z",
            elapsed_seconds: 120,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    render(
      <AuthProvider revalidateOnMount={false}>
        <ReportPage />
      </AuthProvider>
    );

    expect(await screen.findByText("88")).toBeInTheDocument();
    expect(screen.getByText("Excellent")).toBeInTheDocument();
    expect(screen.getByText("Pass")).toBeInTheDocument();
    expect(
      screen.getByText(/clear explanation of consistent hashing/i)
    ).toBeInTheDocument();
    expect(screen.getByText("Consistent hashing")).toBeInTheDocument();
    expect(screen.getByText("Quorum reads")).toBeInTheDocument();
    expect(screen.getByText("Read replicas")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /start another interview/i })
    ).toHaveAttribute("href", "/");
  });

  it("handles report generation errors with retry", async () => {
    const user = userEvent.setup();
    vi.spyOn(global, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: "Failed to parse report." }), {
          status: 502,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            interview_id: REPORT_INTERVIEW_ID,
            topic: "Python",
            difficulty: "Easy",
            score: 50,
            strengths: "Attempted definitions.",
            weaknesses: "Missed core decorator behavior.",
            revision_areas: "Decorators, Generators",
            verdict: "Needs more practice on Python fundamentals.",
            recommendation: "Fail",
            performance_category: "Weak",
            pass_threshold: 70,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: "Not found" }), {
          status: 404,
          headers: { "Content-Type": "application/json" },
        })
      );

    render(
      <AuthProvider revalidateOnMount={false}>
        <ReportPage />
      </AuthProvider>
    );

    expect(
      await screen.findByText(/report generation failed/i)
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /retry evaluation/i }));

    await waitFor(() => {
      expect(screen.getByText("50")).toBeInTheDocument();
    });
    expect(screen.getByText("Fail")).toBeInTheDocument();
    expect(screen.getByText("Weak")).toBeInTheDocument();
  });
});
