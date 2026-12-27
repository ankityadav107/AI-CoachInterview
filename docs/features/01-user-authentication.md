# Feature 1: User Identification and Authentication

**Branch:** `feat/user-authentication`  
**Base Branch:** `main`  
**Status:** In Progress

---

## Step A: Engineering Ticket

- **Title:** Implement User Identification, Authentication, and Session Authorization
- **Problem Statement:** Currently, any unauthenticated caller can start interviews, view any interview UUID, submit messages, or generate reports. There is no concept of user identity, session ownership, or cross-user access isolation, which blocks multi-user deployments and subsequent persistence/analytics features (LevelDB history, PDF exports, performance dashboards).
- **User Story:** As a candidate practicing technical interviews, I want to register, sign in, and log out securely so that my interview sessions and evaluation reports belong strictly to my account and cannot be accessed by other users.
- **Functional Requirements:**
  1. Users can register with `name`, `email`, and `password` (`POST /api/auth/register`).
  2. Users can sign in with `email` and `password` (`POST /api/auth/login`).
  3. Authenticated users can inspect their profile (`GET /api/auth/me`) and log out (`POST /api/auth/logout`).
  4. All interview and report endpoints (`/api/interview/*`, `/api/report/*`) require valid authentication (`401` if unauthenticated).
  5. Every interview session stores its owner `user_id`; cross-user access returns `403 Forbidden`.
  6. Frontend provides `/login` and `/register` pages, authenticated header controls, protected `/interview/[id]` and `/report/[id]` routes, and user-scoped client storage cleared on logout/401.
- **Non-Functional Requirements:**
  - Constant-time password verification using `hashlib.scrypt` with unique 16-byte random salts.
  - Zero third-party auth/crypto dependency bloat; cross-origin Vercel ↔ Render compatibility without relying on brittle third-party cookies.
  - Login rate limiting (`5` failed attempts per `60s` per IP/email key → `429`).
  - Zero secrets, password hashes, or bearer tokens in logs or error payloads.
- **Acceptance Criteria:**
  - Registration/login/logout/me work end-to-end across frontend and backend.
  - Expired, malformed, or logged-out tokens return `401`.
  - Cross-user `GET /api/interview/{id}`, `POST /api/interview/message`, `POST /api/interview/end`, and `POST /api/report/generate` return `403`.
  - All existing + new auth/security tests, lint, typecheck, and production build pass.
- **Dependencies:** None (first feature on `main`). Prerequisite for Features 2, 3, and 4.
- **Edge Cases:** Duplicate email registration (`409`), case-insensitive emails, leading/trailing spaces, expired tokens, revoked tokens after logout, invalid token tampering, concurrent logins, switching accounts in the same browser (`sessionStorage` scoping & clearing).
- **Security Considerations:** `scrypt` password hashing, HMAC-SHA256 signed bearer tokens with `jti` revocation check, CSRF immunity via `Authorization: Bearer` header (no automatic cookie submission), XSS prevention via plain-text rendering, generic `401` login messages to prevent account enumeration, login rate limiting, secret redaction in telemetry.
- **Failure Scenarios:** Missing `AUTH_SECRET_KEY` env var (ephemeral CSPRNG fallback with startup warning), expired session mid-interview (`401` redirects to `/login?reason=expired` while clearing stale token), network failures during auth.
- **Out of Scope:** Email verification, OAuth/SSO providers, password reset emails, RBAC admin roles, LevelDB persistence (handled in Feature 2).

---

## Step B: Codebase Exploration Summary

- **Backend files affected:**
  - `backend/config.py`: Add `AUTH_SECRET_KEY`, `AUTH_TOKEN_TTL_SECONDS`, `LOGIN_RATE_LIMIT_MAX_ATTEMPTS`, `LOGIN_RATE_LIMIT_WINDOW_SECONDS`.
  - `backend/schemas.py`: Add auth request/response Pydantic models (`RegisterRequest`, `LoginRequest`, `UserPublic`, `AuthTokenResponse`, `LogoutResponse`).
  - `backend/services/session_store.py`: Add `user_id` ownership field on `InterviewSession` and `create_session`.
  - `backend/services/telemetry.py`: Add `user_id` support on `log_event` and expand `redact_secrets` for `Authorization` headers and password/token patterns.
  - `backend/routers/interview.py` & `backend/routers/report.py`: Require `get_current_user` dependency and enforce `session.user_id == current_user.user_id` (`403` on mismatch).
  - `backend/main.py`: Mount `auth_router`, expose `user_id` context cleanly.
  - New files: `backend/services/auth_store.py`, `backend/services/auth_service.py`, `backend/routers/auth.py`, `backend/tests/test_auth.py`.
- **Frontend files affected:**
  - `frontend/src/types/interview.ts`: Add `AuthUser`, `AuthTokenResponse`, `LoginRequest`, `RegisterRequest`.
  - `frontend/src/lib/constants.ts`: Scope `sessionStorage` keys by `userId` and clear cached interview data on logout.
  - `frontend/src/lib/api.ts`: Attach `Authorization: Bearer` header, add auth API helpers (`registerUser`, `loginUser`, `logoutUser`, `getCurrentUser`), and trigger unauthorized callback on `401`.
  - `frontend/src/app/layout.tsx` & `frontend/src/components/layout/AppHeader.tsx`: Wrap app in `AuthProvider` and display user identity / Sign In / Sign Out controls.
  - `frontend/src/components/setup/InterviewSetupCard.tsx`, `frontend/src/app/interview/[id]/page.tsx`, `frontend/src/app/report/[id]/page.tsx`: Guard interview/report routes and gate interview setup behind authentication.
  - New files: `frontend/src/lib/auth.ts`, `frontend/src/context/AuthContext.tsx`, `frontend/src/components/auth/ProtectedRoute.tsx`, `frontend/src/app/login/page.tsx`, `frontend/src/app/register/page.tsx`, `frontend/src/__tests__/auth.test.tsx`.

---

## Step C: Technical Design

### Architecture & Data Flow
1. **Token Format**: Compact URL-safe HMAC-SHA256 signed payload (`base64url(header).base64url(payload).base64url(sig)`) containing `sub` (`user_id`), `jti` (unique token ID), `iat`, and `exp`.
2. **Server-Side Revocation & Repository Abstraction**: `InMemoryAuthStore` stores `UserRecord` (indexed by `user_id` and normalized `email`) and active `AuthSessionRecord` (`jti`, `user_id`, `expires_at`, `revoked`) with amortized expiration pruning. Keeping this interface clean lets Feature 2 swap in LevelDB with zero changes to `auth_service.py` or `routers/auth.py`.
3. **Why Bearer Tokens over Cross-Origin Cookies**: The frontend runs on `.vercel.app` while the backend runs on `.onrender.com`. Modern browsers block third-party `SameSite=None` cookies by default (especially Safari ITP), breaking cookie-based auth in production. Explicit `Authorization: Bearer` headers work deterministically across origins and eliminate CSRF attack surfaces.
4. **Rollback Strategy**: Feature is self-contained on `feat/user-authentication`. Reverting the PR restores anonymous MVP access immediately; `AUTH_TOKEN_TTL_SECONDS` and `LOGIN_RATE_LIMIT_*` are env-configurable without code changes.
