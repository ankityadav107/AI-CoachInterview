import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { AuthProvider } from "@/context/AuthContext";
import {
  clearAuthState,
  getAccessToken,
  getStoredAuthState,
  sanitizeNextPath,
  saveAuthState,
} from "@/lib/auth";
import { sendTelemetry } from "@/lib/telemetry";
import { getStoredSession, saveStoredSession } from "@/lib/constants";
import { startInterview } from "@/lib/api";
import { AppHeader } from "@/components/layout/AppHeader";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { InterviewSetupCard } from "@/components/setup/InterviewSetupCard";
import LoginPage from "@/app/login/page";
import RegisterPage from "@/app/register/page";

const pushMock = vi.fn();
const replaceMock = vi.fn();
let currentPathname = "/";
let searchParamMap: Record<string, string> = {};

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock }),
  usePathname: () => currentPathname,
  useSearchParams: () => ({
    get: (key: string) => searchParamMap[key] ?? null,
  }),
}));

describe("Frontend authentication, route protection, and session lifecycle", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    pushMock.mockReset();
    replaceMock.mockReset();
    currentPathname = "/";
    searchParamMap = {};
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it("validates registration inputs and stores token on successful signup", async () => {
    const user = userEvent.setup();
    vi.spyOn(global, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          access_token: "jwt-reg-123",
          token_type: "bearer",
          expires_in: 3600,
          user: {
            id: "u-1",
            name: "Alice Candidate",
            email: "alice@example.com",
            created_at: "2026-12-27T00:00:00Z",
          },
        }),
        { status: 201, headers: { "Content-Type": "application/json" } }
      )
    );

    render(
      <AuthProvider>
        <RegisterPage />
      </AuthProvider>
    );

    // Weak password blocked client-side
    await user.type(screen.getByLabelText(/full name/i), "Alice Candidate");
    await user.type(screen.getByLabelText(/email/i), "alice@example.com");
    await user.type(screen.getByLabelText(/password/i), "onlyletters");
    await user.click(screen.getByRole("button", { name: /create account/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /at least one letter and one number/i
    );

    // Fix password and submit
    await user.clear(screen.getByLabelText(/password/i));
    await user.type(screen.getByLabelText(/password/i), "StrongPass1");
    await user.click(screen.getByRole("button", { name: /create account/i }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/");
    });
    expect(getStoredAuthState()?.access_token).toBe("jwt-reg-123");
  });

  it("sanitizes unsafe open-redirect next params on login and displays expired notice", async () => {
    const user = userEvent.setup();
    searchParamMap = { reason: "expired", next: "https://evil.example.com/phish" };

    vi.spyOn(global, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          access_token: "jwt-login-456",
          token_type: "bearer",
          expires_in: 3600,
          user: {
            id: "u-2",
            name: "Bob Candidate",
            email: "bob@example.com",
            created_at: "2026-12-27T00:00:00Z",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(
      <AuthProvider>
        <LoginPage />
      </AuthProvider>
    );

    expect(
      screen.getByText(/your session has expired\. please sign in again/i)
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText(/email/i), "bob@example.com");
    await user.type(screen.getByLabelText(/password/i), "StrongPass1");
    await user.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/");
    });
  });

  it("redirects unauthenticated users away from ProtectedRoute and prompts sign-in in setup card", async () => {
    currentPathname = "/interview/abc";

    render(
      <AuthProvider>
        <ProtectedRoute>
          <div>Secret Interview Content</div>
        </ProtectedRoute>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/login?next=%2Finterview%2Fabc");
    });
    expect(screen.queryByText("Secret Interview Content")).not.toBeInTheDocument();

    render(
      <AuthProvider>
        <InterviewSetupCard
          selectedTopicOption="Python"
          onTopicOptionChange={() => {}}
        />
      </AuthProvider>
    );

    expect(
      screen.getByText(/sign in to launch and isolate your personal interview session/i)
    ).toBeInTheDocument();
  });

  it("attaches Bearer token, clears session on 401, and revokes on logout", async () => {
    const user = userEvent.setup();
    saveAuthState({
      access_token: "active-jwt-token",
      token_type: "bearer",
      expires_in: 3600,
      user: {
        id: "u-3",
        name: "Carol Engineer",
        email: "carol@example.com",
        created_at: "2026-12-27T00:00:00Z",
      },
    });
    saveStoredSession({
      interview_id: "sess-1",
      topic: "React",
      difficulty: "Easy",
      status: "active",
      messages: [],
      question_count: 1,
      max_questions: 8,
      max_duration_seconds: 1800,
      started_at: "2026-12-27T00:00:00Z",
    });

    const fetchSpy = vi
      .spyOn(global, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "Logged out successfully." }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: "Session expired." }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        })
      );

    render(
      <AuthProvider revalidateOnMount={false}>
        <AppHeader />
      </AuthProvider>
    );

    expect(screen.getByText("Carol Engineer")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /sign out/i }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/login");
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/auth\/logout$/),
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer active-jwt-token",
        }),
      })
    );
    expect(getStoredAuthState()).toBeNull();
    expect(getStoredSession("sess-1", "u-3")).toBeNull();

    // 401 on protected endpoint clears any remaining token
    saveAuthState({
      access_token: "expired-jwt",
      token_type: "bearer",
      expires_in: 3600,
      user: {
        id: "u-3",
        name: "Carol Engineer",
        email: "carol@example.com",
        created_at: "2026-12-27T00:00:00Z",
      },
    });
    await expect(
      startInterview({ topic: "Python", difficulty: "Easy" })
    ).rejects.toMatchObject({ status: 401 });
    expect(getStoredAuthState()).toBeNull();
  });

  it("preserves reason=expired on 401 inside ProtectedRoute and cleanly signs out on 401 logout", async () => {
    const user = userEvent.setup();
    currentPathname = "/interview/sess-expired";
    saveAuthState({
      access_token: "expiring-jwt",
      token_type: "bearer",
      expires_in: 3600,
      user: {
        id: "u-race",
        name: "Race Tester",
        email: "race@example.com",
        created_at: "2026-12-27T00:00:00Z",
      },
    });

    vi.spyOn(global, "fetch")
      // 1st call: mount /api/auth/me returns 200
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "u-race",
            name: "Race Tester",
            email: "race@example.com",
            created_at: "2026-12-27T00:00:00Z",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      // 2nd call: startInterview gets 401
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: "Session expired." }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        })
      );

    render(
      <AuthProvider>
        <ProtectedRoute>
          <div>Protected Active View</div>
        </ProtectedRoute>
      </AuthProvider>
    );

    expect(await screen.findByText("Protected Active View")).toBeInTheDocument();

    await expect(
      startInterview({ topic: "React", difficulty: "Easy" })
    ).rejects.toMatchObject({ status: 401 });

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith(
        "/login?reason=expired&next=%2Finterview%2Fsess-expired"
      );
    });
    // Must not overwrite reason=expired with plain /login?next=...
    expect(replaceMock).toHaveBeenCalledTimes(1);

    // Part B: Sign Out from ProtectedRoute when /logout itself returns 401
    replaceMock.mockReset();
    pushMock.mockReset();
    saveAuthState({
      access_token: "stale-jwt",
      token_type: "bearer",
      expires_in: 3600,
      user: {
        id: "u-race",
        name: "Race Tester",
        email: "race@example.com",
        created_at: "2026-12-27T00:00:00Z",
      },
    });
    vi.restoreAllMocks();
    vi.spyOn(global, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "u-race",
            name: "Race Tester",
            email: "race@example.com",
            created_at: "2026-12-27T00:00:00Z",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: "Expired." }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        })
      );

    render(
      <AuthProvider>
        <AppHeader />
        <ProtectedRoute>
          <div>Owned Room</div>
        </ProtectedRoute>
      </AuthProvider>
    );

    expect(await screen.findByText("Owned Room")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /sign out/i }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/login");
    });
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("ignores stale mount /api/auth/me response after logout and syncs storage events", async () => {
    const user = userEvent.setup();
    saveAuthState({
      access_token: "token-before-logout",
      token_type: "bearer",
      expires_in: 3600,
      user: {
        id: "u-stale",
        name: "Initial User",
        email: "initial@example.com",
        created_at: "2026-12-27T00:00:00Z",
      },
    });

    let resolveMe!: (value: Response) => void;
    const mePromise = new Promise<Response>((resolve) => {
      resolveMe = resolve;
    });

    vi.spyOn(global, "fetch")
      .mockImplementationOnce(() => mePromise)
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "Logged out successfully." }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );

    render(
      <AuthProvider>
        <AppHeader />
      </AuthProvider>
    );

    expect(screen.getByText("Initial User")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /sign out/i }));
    await waitFor(() => {
      expect(screen.queryByText("Initial User")).not.toBeInTheDocument();
    });

    // Stale /me response resolves late and must not resurrect signed-out user
    resolveMe(
      new Response(
        JSON.stringify({
          id: "u-stale",
          name: "Initial User",
          email: "initial@example.com",
          created_at: "2026-12-27T00:00:00Z",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Initial User")).not.toBeInTheDocument();

    // Cross-tab storage event sync updates authenticated state
    saveAuthState({
      access_token: "tab2-token",
      token_type: "bearer",
      expires_in: 3600,
      user: {
        id: "u-tab2",
        name: "Tab Two User",
        email: "tab2@example.com",
        created_at: "2026-12-27T00:00:00Z",
      },
    });
    window.dispatchEvent(
      new StorageEvent("storage", { key: "ai_coach_auth_state" })
    );
    expect(await screen.findByText("Tab Two User")).toBeInTheDocument();
  });

  it("handles locked-down localStorage SecurityError gracefully and enforces token expiry in telemetry", () => {
    const originalDesc = Object.getOwnPropertyDescriptor(window, "localStorage");
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("Storage disabled", "SecurityError");
      },
    });

    try {
      saveAuthState({
        access_token: "mem-only-token",
        token_type: "bearer",
        expires_in: 3600,
        user: {
          id: "u-mem",
          name: "Mem User",
          email: "mem@example.com",
          created_at: "2026-12-27T00:00:00Z",
        },
      });
      expect(getStoredAuthState()?.user.name).toBe("Mem User");
      expect(getAccessToken()).toBe("mem-only-token");

      const fetchSpy = vi
        .spyOn(global, "fetch")
        .mockResolvedValue(new Response(null, { status: 202 }));
      sendTelemetry(
        {
          level: "info",
          event: "mem_telemetry",
          action: "test",
          message: "ok",
        },
        true
      );
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/telemetry\/log$/),
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: "Bearer mem-only-token",
          }),
        })
      );

      // Expired in-memory token must not be forwarded in telemetry
      saveAuthState({
        access_token: "expired-mem-token",
        token_type: "bearer",
        expires_in: -10,
        user: {
          id: "u-mem",
          name: "Mem User",
          email: "mem@example.com",
          created_at: "2026-12-27T00:00:00Z",
        },
      });
      fetchSpy.mockClear();
      sendTelemetry(
        {
          level: "info",
          event: "expired_telemetry",
          action: "test",
          message: "ok",
        },
        true
      );
      const callHeaders = fetchSpy.mock.calls[0]?.[1]?.headers as Record<string, string>;
      expect(callHeaders.Authorization).toBeUndefined();
      clearAuthState();
    } finally {
      if (originalDesc) {
        Object.defineProperty(window, "localStorage", originalDesc);
      }
    }
  });

  it("blocks double submission on registration, sanitizes open redirects, and exposes accessible error semantics", async () => {
    expect(sanitizeNextPath("/\\evil.com")).toBe("/");
    expect(sanitizeNextPath("//evil.com")).toBe("/");
    expect(sanitizeNextPath("https://evil.com/phish")).toBe("/");
    expect(sanitizeNextPath("/login?foo=1")).toBe("/");
    expect(sanitizeNextPath("/register")).toBe("/");
    expect(sanitizeNextPath("/interview/123?tab=chat")).toBe("/interview/123?tab=chat");

    const user = userEvent.setup();
    let resolveReg!: (res: Response) => void;
    const regPromise = new Promise<Response>((resolve) => {
      resolveReg = resolve;
    });
    const fetchSpy = vi.spyOn(global, "fetch").mockImplementationOnce(() => regPromise);

    render(
      <AuthProvider revalidateOnMount={false}>
        <RegisterPage />
      </AuthProvider>
    );

    await user.type(screen.getByLabelText(/full name/i), "Double Clicker");
    await user.type(screen.getByLabelText(/email/i), "double@example.com");
    await user.type(screen.getByLabelText(/password/i), "StrongPass1");

    const submitBtn = screen.getByRole("button", { name: /create account/i });
    await user.dblClick(submitBtn);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    resolveReg(
      new Response(
        JSON.stringify({
          access_token: "jwt-dbl",
          token_type: "bearer",
          expires_in: 3600,
          user: {
            id: "u-dbl",
            name: "Double Clicker",
            email: "double@example.com",
            created_at: "2026-12-27T00:00:00Z",
          },
        }),
        { status: 201, headers: { "Content-Type": "application/json" } }
      )
    );
    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/");
    });

    // Mobile accessible link name in AppHeader on protected routes
    currentPathname = "/interview/abc";
    render(
      <AuthProvider revalidateOnMount={false}>
        <AppHeader />
      </AuthProvider>
    );
    expect(screen.getByRole("link", { name: /new interview/i })).toBeInTheDocument();
  });
});
