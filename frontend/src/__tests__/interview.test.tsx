import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { saveStoredSession } from "@/lib/constants";
import { saveAuthState } from "@/lib/auth";
import { AuthProvider } from "@/context/AuthContext";
import InterviewRoomPage from "@/app/interview/[id]/page";

const pushMock = vi.fn();
const INTERVIEW_ID = "22222222-2222-4222-8222-222222222222";

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: INTERVIEW_ID }),
  usePathname: () => `/interview/${INTERVIEW_ID}`,
  useRouter: () => ({ push: pushMock, replace: vi.fn() }),
}));

function seedActiveSession() {
  saveStoredSession({
    interview_id: INTERVIEW_ID,
    topic: "TypeScript",
    difficulty: "Medium",
    status: "active",
    messages: [
      {
        id: "m1",
        role: "assistant",
        content: "How do discriminated unions help model state machines?",
      },
    ],
    question_count: 1,
    max_questions: 8,
    max_duration_seconds: 1800,
    started_at: new Date().toISOString(),
  });
}

describe("InterviewRoomPage", () => {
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

  it("sends answers, prevents duplicate submissions, and handles completion", async () => {
    seedActiveSession();
    const user = userEvent.setup();

    let resolveFirstRequest!: (value: Response) => void;
    const pendingPromise = new Promise<Response>((resolve) => {
      resolveFirstRequest = resolve;
    });

    const fetchSpy = vi
      .spyOn(global, "fetch")
      .mockReturnValueOnce(pendingPromise)
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            interview_id: INTERVIEW_ID,
            message: "Well done. That concludes our interview.",
            is_complete: true,
            status: "completed",
            question_count: 2,
            max_questions: 8,
            elapsed_seconds: 45,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    render(
      <AuthProvider revalidateOnMount={false}>
        <InterviewRoomPage />
      </AuthProvider>
    );

    expect(
      await screen.findByText(/how do discriminated unions help model state machines/i)
    ).toBeInTheDocument();

    const textarea = screen.getByLabelText(/your answer/i);
    await user.type(textarea, "They use a common literal tag property for narrowing.");

    const submitBtn = screen.getByRole("button", { name: /submit answer/i });
    await user.click(submitBtn);

    // While in-flight, loading indicator appears and submit button is disabled
    expect(screen.getByText(/ai interviewer is thinking/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /submitting/i })).toBeDisabled();

    // Clicking again while disabled does not fire a second request
    await user.click(screen.getByRole("button", { name: /submitting/i }));
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    resolveFirstRequest(
      new Response(
        JSON.stringify({
          interview_id: INTERVIEW_ID,
          message: "Good. Now explain exhaustive checking with never.",
          is_complete: false,
          status: "active",
          question_count: 2,
          max_questions: 8,
          elapsed_seconds: 20,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    expect(
      await screen.findByText(/explain exhaustive checking with never/i)
    ).toBeInTheDocument();

    // Second turn triggers natural completion
    await user.type(
      screen.getByLabelText(/your answer/i),
      "The never type catches unhandled union cases at compile time."
    );
    await user.click(screen.getByRole("button", { name: /submit answer/i }));

    expect(
      await screen.findByText(/that concludes our interview/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/interview complete/i)).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /view performance report/i })
    );
    expect(pushMock).toHaveBeenCalledWith(`/report/${INTERVIEW_ID}`);
  });

  it("preserves candidate input and allows retry when submission fails", async () => {
    seedActiveSession();
    const user = userEvent.setup();

    vi.spyOn(global, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: "Temporary timeout." }), {
          status: 504,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            interview_id: INTERVIEW_ID,
            message: "Thanks, let's move to generics.",
            is_complete: false,
            status: "active",
            question_count: 2,
            max_questions: 8,
            elapsed_seconds: 30,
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
    await user.type(textarea, "Discriminated unions improve type safety.");
    await user.click(screen.getByRole("button", { name: /submit answer/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Temporary timeout.");
    expect(screen.getByLabelText(/your answer/i)).toHaveValue(
      "Discriminated unions improve type safety."
    );

    await user.click(screen.getByRole("button", { name: /retry/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/thanks, let's move to generics/i)
      ).toBeInTheDocument();
    });
    expect(screen.getByLabelText(/your answer/i)).toHaveValue("");
  });
});
