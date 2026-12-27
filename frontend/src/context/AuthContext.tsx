"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  getCurrentUser,
  loginUser,
  logoutUser,
  registerUser,
} from "@/lib/api";
import {
  AUTH_STORAGE_KEY,
  AUTH_UNAUTHORIZED_EVENT,
  clearAuthState,
  getAccessToken,
  getStoredAuthState,
  saveAuthState,
  updateStoredUser,
} from "@/lib/auth";
import { clearUserCachedInterviews } from "@/lib/constants";
import { logAction } from "@/lib/telemetry";
import type {
  AuthUser,
  LoginRequest,
  RegisterRequest,
} from "@/types/interview";

export type AuthRedirectMode = "none" | "expired" | "logged_out";

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  isLoading: boolean;
  isLoggingOut: boolean;
  isAuthenticated: boolean;
  redirectMode: AuthRedirectMode;
  login: (payload: LoginRequest) => Promise<AuthUser>;
  register: (payload: RegisterRequest) => Promise<AuthUser>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({
  children,
  revalidateOnMount = true,
}: {
  children: React.ReactNode;
  revalidateOnMount?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [redirectMode, setRedirectMode] = useState<AuthRedirectMode>("none");
  const logoutLockRef = useRef(false);

  useEffect(() => {
    if (pathname?.startsWith("/login") || pathname?.startsWith("/register")) {
      setRedirectMode("none");
    }
  }, [pathname]);

  useEffect(() => {
    let cancelled = false;
    const stored = getStoredAuthState();
    if (!stored) {
      setUser(null);
      setToken(null);
      setIsLoading(false);
      return;
    }

    const initialToken = stored.access_token;
    setUser(stored.user);
    setToken(initialToken);
    setIsLoading(false);

    if (!revalidateOnMount) {
      return;
    }

    // Re-validate session against backend on app mount
    void getCurrentUser()
      .then((freshUser) => {
        if (!cancelled && getAccessToken() === initialToken) {
          setUser(freshUser);
          updateStoredUser(freshUser);
        }
      })
      .catch(() => {
        // 401 is handled via AUTH_UNAUTHORIZED_EVENT; transient network error keeps stored session
      });

    return () => {
      cancelled = true;
    };
  }, [revalidateOnMount]);

  useEffect(() => {
    function handleUnauthorized() {
      setRedirectMode("expired");
      clearUserCachedInterviews();
      clearAuthState();
      setUser(null);
      setToken(null);
      const activePath =
        pathname ||
        (typeof window !== "undefined" ? window.location.pathname : "/");
      const activeSearch =
        typeof window !== "undefined" ? window.location.search : "";
      if (
        !activePath.startsWith("/login") &&
        !activePath.startsWith("/register")
      ) {
        const nextPath = `${activePath}${activeSearch}`;
        router.replace(
          `/login?reason=expired&next=${encodeURIComponent(nextPath)}`
        );
      }
    }

    function handleStorageSync(event: StorageEvent) {
      if (event.key !== null && event.key !== AUTH_STORAGE_KEY) {
        return;
      }
      const latest = getStoredAuthState();
      if (!latest) {
        clearUserCachedInterviews();
        setUser(null);
        setToken(null);
      } else {
        setRedirectMode("none");
        setUser(latest.user);
        setToken(latest.access_token);
      }
    }

    window.addEventListener(AUTH_UNAUTHORIZED_EVENT, handleUnauthorized);
    window.addEventListener("storage", handleStorageSync);
    return () => {
      window.removeEventListener(AUTH_UNAUTHORIZED_EVENT, handleUnauthorized);
      window.removeEventListener("storage", handleStorageSync);
    };
  }, [pathname, router]);

  const login = useCallback(async (payload: LoginRequest): Promise<AuthUser> => {
    const res = await loginUser(payload);
    const saved = saveAuthState(res);
    setRedirectMode("none");
    setUser(saved.user);
    setToken(saved.access_token);
    logAction("user_logged_in", "User signed in", {
      metadata: { userId: saved.user.id },
    });
    return saved.user;
  }, []);

  const register = useCallback(
    async (payload: RegisterRequest): Promise<AuthUser> => {
      const res = await registerUser(payload);
      const saved = saveAuthState(res);
      setRedirectMode("none");
      setUser(saved.user);
      setToken(saved.access_token);
      logAction("user_registered", "User created account", {
        metadata: { userId: saved.user.id },
      });
      return saved.user;
    },
    []
  );

  const logout = useCallback(async (): Promise<void> => {
    if (logoutLockRef.current) {
      return;
    }
    logoutLockRef.current = true;
    setIsLoggingOut(true);
    setRedirectMode("logged_out");
    try {
      if (getAccessToken() || token) {
        await logoutUser();
      }
    } catch {
      // Proceed with local session teardown even if server session already expired
    } finally {
      clearUserCachedInterviews();
      clearAuthState();
      setUser(null);
      setToken(null);
      logAction("user_logged_out", "User signed out");
      router.push("/login");
      logoutLockRef.current = false;
      setIsLoggingOut(false);
    }
  }, [router, token]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      token,
      isLoading,
      isLoggingOut,
      isAuthenticated: Boolean(user && token),
      redirectMode,
      login,
      register,
      logout,
    }),
    [user, token, isLoading, isLoggingOut, redirectMode, login, register, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return ctx;
}
