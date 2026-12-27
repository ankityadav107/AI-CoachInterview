import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";

import { CUSTOM_TOPIC_VALUE, getStoredSession } from "@/lib/constants";
import { saveAuthState } from "@/lib/auth";
import { AuthProvider } from "@/context/AuthContext";
import { InterviewSetupCard } from "@/components/setup/InterviewSetupCard";

const pushMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    replace: vi.fn(),
  }),
  usePathname: () => "/",
}));

function SetupWrapper({ initialTopic = "Python" }: { initialTopic?: string }) {
  const [topic, setTopic] = useState(initialTopic);
  return (
    <AuthProvider revalidateOnMount={false}>
      <InterviewSetupCard
        selectedTopicOption={topic}
        onTopicOptionChange={setTopic}
      />
    </AuthProvider>
  );
}

describe("InterviewSetupCard", () => {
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

  it("validates custom topic length before starting an interview", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(global, "fetch");

    render(<SetupWrapper initialTopic={CUSTOM_TOPIC_VALUE} />);

    const input = screen.getByLabelText("Custom Topic");
    await user.type(input, "A");
    await user.click(screen.getByRole("button", { name: /begin interview/i }));

    expect(
      screen.getByText(/custom topic must be at least 2 characters long/i)
    ).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("starts an interview, saves session state, and navigates to the interview room", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          interview_id: "11111111-1111-4111-8111-111111111111",
          topic: "Python",
          difficulty: "Hard",
          status: "active",
          message: "Explain how Python's memory allocator manages small objects.",
          question_count: 1,
          max_questions: 8,
          max_duration_seconds: 1800,
          started_at: "2026-12-27T00:00:00Z",
        }),
        { status: 201, headers: { "Content-Type": "application/json" } }
      )
    );

    render(<SetupWrapper initialTopic="Python" />);

    await user.click(screen.getByRole("radio", { name: /hard/i }));
    await user.click(screen.getByRole("button", { name: /begin interview/i }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith(
        "/interview/11111111-1111-4111-8111-111111111111"
      );
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/interview\/start$/),
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ topic: "Python", difficulty: "Hard" }),
      })
    );

    const stored = getStoredSession("11111111-1111-4111-8111-111111111111");
    expect(stored).not.toBeNull();
    expect(stored?.messages[0]?.content).toContain("memory allocator");
  });

  it("shows an error banner with retry when starting fails", async () => {
    const user = userEvent.setup();
    vi.spyOn(global, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: "AI service unavailable." }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      })
    );

    render(<SetupWrapper initialTopic="React" />);
    await user.click(screen.getByRole("button", { name: /begin interview/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "AI service unavailable."
    );
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
  });
});
