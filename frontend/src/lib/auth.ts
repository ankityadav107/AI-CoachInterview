import type { AuthTokenResponse, AuthUser } from "@/types/interview";

export const AUTH_STORAGE_KEY = "ai_coach_auth_state";
export const AUTH_UNAUTHORIZED_EVENT = "ai-coach:unauthorized";

export interface StoredAuthState {
  access_token: string;
  expires_at: number;
  user: AuthUser;
}

let memoryAuthState: StoredAuthState | null = null;
let persistedToLocalStorage = false;

export function sanitizeNextPath(rawNext: string | null): string {
  if (!rawNext) return "/";
  const trimmed = rawNext.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    /[\u0000-\u001F\u007F]/.test(trimmed)
  ) {
    return "/";
  }
  try {
    const parsed = new URL(trimmed, "https://app.local");
    if (parsed.origin !== "https://app.local") {
      return "/";
    }
    if (
      parsed.pathname.startsWith("/login") ||
      parsed.pathname.startsWith("/register")
    ) {
      return "/";
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/";
  }
}

export function saveAuthState(auth: AuthTokenResponse): StoredAuthState {
  const expiresAt = Date.now() + auth.expires_in * 1000;
  const state: StoredAuthState = {
    access_token: auth.access_token,
    expires_at: expiresAt,
    user: auth.user,
  };
  memoryAuthState = state;
  persistedToLocalStorage = false;

  if (typeof window !== "undefined") {
    try {
      const storage = window.localStorage;
      if (storage) {
        storage.setItem(AUTH_STORAGE_KEY, JSON.stringify(state));
        persistedToLocalStorage = true;
      }
    } catch {
      // Locked-down storage / quota exceeded: retain in-memory auth fallback
    }
  }
  return state;
}

export function getStoredAuthState(): StoredAuthState | null {
  if (typeof window !== "undefined") {
    try {
      const storage = window.localStorage;
      if (storage) {
        const raw = storage.getItem(AUTH_STORAGE_KEY);
        if (!raw) {
          if (
            !persistedToLocalStorage &&
            memoryAuthState &&
            Date.now() < memoryAuthState.expires_at
          ) {
            return memoryAuthState;
          }
          memoryAuthState = null;
          persistedToLocalStorage = false;
          return null;
        }
        const parsed = JSON.parse(raw) as StoredAuthState;
        if (
          !parsed ||
          typeof parsed.access_token !== "string" ||
          !parsed.user?.id ||
          typeof parsed.expires_at !== "number"
        ) {
          storage.removeItem(AUTH_STORAGE_KEY);
          memoryAuthState = null;
          persistedToLocalStorage = false;
          return null;
        }
        if (Date.now() >= parsed.expires_at) {
          storage.removeItem(AUTH_STORAGE_KEY);
          memoryAuthState = null;
          persistedToLocalStorage = false;
          return null;
        }
        memoryAuthState = parsed;
        persistedToLocalStorage = true;
        return parsed;
      }
    } catch {
      // Fall back to in-memory state if localStorage getter or calls throw
    }
  }

  if (memoryAuthState && Date.now() < memoryAuthState.expires_at) {
    return memoryAuthState;
  }
  memoryAuthState = null;
  persistedToLocalStorage = false;
  return null;
}

export function updateStoredUser(user: AuthUser): void {
  const current = getStoredAuthState();
  if (!current) return;
  const updated: StoredAuthState = { ...current, user };
  memoryAuthState = updated;
  if (typeof window !== "undefined") {
    try {
      const storage = window.localStorage;
      if (storage) {
        storage.setItem(AUTH_STORAGE_KEY, JSON.stringify(updated));
        persistedToLocalStorage = true;
      }
    } catch {
      // Retain updated memoryAuthState when storage is unavailable
    }
  }
}

export function getAccessToken(): string | null {
  return getStoredAuthState()?.access_token ?? null;
}

export function clearAuthState(): void {
  memoryAuthState = null;
  persistedToLocalStorage = false;
  if (typeof window !== "undefined") {
    try {
      const storage = window.localStorage;
      if (storage) {
        storage.removeItem(AUTH_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }
}

export function notifyUnauthorized(reason: "expired" | "unauthorized" = "expired"): void {
  clearAuthState();
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(AUTH_UNAUTHORIZED_EVENT, { detail: { reason } })
    );
  }
}
