# AI Interview Coach — Frontend Implementation Plan

This document details the architecture, API contracts, component design, state management, error handling, accessibility, and testing plan for the `frontend/` Next.js 14 application.

---

## 1. Codebase Baseline & Dependency Context

- **Framework & Tooling**: Next.js `14.2.35` (App Router), React 18, TypeScript (`strict: true`, `@/*` -> `./src/*`), Tailwind CSS (`tailwindcss-animate`, HSL CSS variables in `src/app/globals.css`), `lucide-react`.
- **UI Primitives (`frontend/src/components/ui/`)**: `shadcn/ui` (`default` style, `slate` base color) with `badge.tsx`, `button.tsx`, `card.tsx`, `input.tsx`, `label.tsx`, `progress.tsx`, `select.tsx`, `textarea.tsx`, and `cn()` in `frontend/src/lib/utils.ts`.
- **Backend Dependency**:
  - The frontend integrates with the FastAPI backend via `NEXT_PUBLIC_API_BASE_URL` (default `http://localhost:8000`).
  - `backend/services/llm_service.py` provides `get_next_interviewer_message` and `generate_interview_report`.
  - **Model note**: `llm_service.py` configures `MODEL_NAME = "llama-3.3-70b-versatile"`. Live verification against Groq returned `404 model_not_found` for that model on the current Groq account (available chat models on the account: `openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `qwen/qwen3.8-27b`), so `MODEL_NAME` must be updated or made configurable before running live end-to-end sessions.

---

## 2. Frontend Folder & File Architecture

```text
frontend/
├── .env.example                       # NEXT_PUBLIC_API_BASE_URL=http://localhost:8000
├── .env.local                         # Local environment override (gitignored)
├── vitest.config.mts                  # Vitest + jsdom configuration
├── vitest.setup.ts                    # Testing Library matchers + Radix DOM polyfills
└── src/
    ├── types/
    │   └── interview.ts               # Shared TypeScript interfaces matching FastAPI schemas
    ├── lib/
    │   ├── utils.ts                   # cn() utility
    │   ├── constants.ts               # Topics, difficulty options, scoring rubric, sessionStorage helpers
    │   └── api.ts                     # Typed fetch client, AbortController timeouts, ApiClientError
    ├── components/
    │   ├── layout/
    │   │   └── AppHeader.tsx          # Sticky top header with branding and route-aware CTA
    │   ├── landing/
    │   │   ├── HeroSection.tsx        # Value proposition and primary Start Interview CTA
    │   │   ├── FeaturesSection.tsx    # Feature cards and 3-step How It Works section
    │   │   └── TopicPreviewGrid.tsx   # Interactive topic pills that pre-fill setup
    │   ├── setup/
    │   │   └── InterviewSetupCard.tsx # Topic select/custom input, difficulty selector, validation
    │   ├── interview/
    │   │   ├── InterviewHeader.tsx    # Topic, difficulty/status badges, question count, timer, End button
    │   │   ├── MessageList.tsx        # Scrollable transcript, auto-scroll sentinel, loading indicator
    │   │   ├── MessageBubble.tsx      # Plain-text message rendering for AI and candidate turns
    │   │   ├── AnswerComposer.tsx     # Multiline textarea, submit/retry bar, completion CTA
    │   │   └── EndInterviewDialog.tsx # Accessible confirmation modal before ending early
    │   └── report/
    │       ├── ScoreOverviewCard.tsx  # Score/100, Progress bar, Pass/Fail badge, performance tier
    │       ├── EvaluationGrid.tsx     # Verdict, Strengths, Weaknesses, and Revision Areas badges
    │       └── ReportActions.tsx      # Start Another Interview link + collapsible transcript review
    ├── app/
    │   ├── layout.tsx                 # Root layout with Geist fonts, metadata, and AppHeader
    │   ├── globals.css                # Tailwind directives and Slate CSS theme tokens
    │   ├── page.tsx                   # Landing page and interview configuration
    │   ├── interview/[id]/page.tsx    # Active interview conversational room
    │   └── report/[id]/page.tsx       # Performance evaluation report page
    └── __tests__/
        ├── setup.test.tsx             # Setup validation, start request, error recovery
        ├── interview.test.tsx         # Answer submission, double-submit lock, completion, retry
        └── report.test.tsx            # Report metrics, badges, revision tags, retry on failure
```

### Routing & State Design Decision
- Dedicated App Router routes (`/`, `/interview/[id]`, `/report/[id]`) are used instead of a single-page client state machine so browser navigation, shareable/refreshable session URLs, and separation of concerns work naturally without adding Redux or external state libraries.
- Active session metadata is cached in `sessionStorage` for instant zero-flicker hydration across route transitions, with `GET /api/interview/{interview_id}` used as a server fallback when `sessionStorage` is empty (e.g., hard refresh or opening the URL directly).

---

## 3. TypeScript Contracts (`src/types/interview.ts`)

| Type | Key Fields | Matches Backend Endpoint |
| --- | --- | --- |
| `DifficultyLevel` | `"Easy" \| "Medium" \| "Hard"` | `POST /api/interview/start` |
| `InterviewStatus` | `"active" \| "completed"` | All `/api/interview/*` |
| `StartInterviewRequest` | `{ topic, difficulty }` | `POST /api/interview/start` |
| `StartInterviewResponse` | `{ interview_id, topic, difficulty, status, message, question_count, max_questions, max_duration_seconds, started_at }` | `POST /api/interview/start` |
| `InterviewStateResponse` | `{ interview_id, topic, difficulty, status, messages, question_count, max_questions, max_duration_seconds, started_at, elapsed_seconds }` | `GET /api/interview/{id}` |
| `SendMessageRequest` | `{ interview_id, answer, client_message_id? }` | `POST /api/interview/message` |
| `SendMessageResponse` | `{ interview_id, message, is_complete, status, question_count, max_questions, elapsed_seconds }` | `POST /api/interview/message` |
| `EndInterviewRequest` / `Response` | `{ interview_id }` -> `{ interview_id, status, elapsed_seconds }` | `POST /api/interview/end` |
| `GenerateReportRequest` | `{ interview_id }` | `POST /api/report/generate` |
| `InterviewReport` | `{ interview_id, topic, difficulty, score, strengths, weaknesses, revision_areas, verdict, recommendation, performance_category, pass_threshold }` | `POST /api/report/generate` |

---

## 4. Centralized API Client (`src/lib/api.ts`)

- Reads `NEXT_PUBLIC_API_BASE_URL` (defaults to `http://localhost:8000` with trailing slashes stripped).
- Wraps `fetch` in a generic `request<T>(path, init, timeoutMs)` helper:
  - Enforces a 35-second `AbortController` timeout for LLM endpoints (`5s` for `/health`).
  - Parses JSON or text error payloads safely without throwing unhandled `SyntaxError` exceptions.
  - Throws `ApiClientError(message, status, retryable)` where `retryable` is `true` for network failures, timeouts (`504`), rate limits (`429`), and server errors (`>= 500`).
  - Never exposes server stack traces or credentials.

---

## 5. Page & Component Behavior Specification

### A. Landing & Configuration (`/` — `src/app/page.tsx`)
1. **HeroSection**: Branding, brief description, primary `Start Interview` CTA (smooth-scrolls to `#configure` and focuses the topic selector), and `How It Works` anchor link.
2. **InterviewSetupCard**:
   - **Topic Selection**: `Select` dropdown with the 13 predefined engineering topics (`JavaScript`, `TypeScript`, `React`, `Next.js`, `Python`, `Node.js`, `FastAPI`, `PostgreSQL`, `Data Structures and Algorithms`, `System Design`, `Distributed Systems`, `AI Engineering`, `DevOps`) plus `Custom topic`.
   - **Custom Topic Input**: Revealed when `Custom topic` is selected; validates trimmed length between `2` and `100` characters.
   - **Difficulty Selection**: Accessible `radiogroup` with `Easy`, `Medium`, and `Hard` descriptions.
   - **Submission Guard**: Synchronous `useRef` + `isStarting` state prevents duplicate `POST /api/interview/start` requests. On failure, displays an inline alert with a **Retry** button.
3. **TopicPreviewGrid & FeaturesSection**: Clicking any topic badge pre-selects that topic in `InterviewSetupCard` and scrolls into view.

### B. Interview Room (`/interview/[id]` — `src/app/interview/[id]/page.tsx`)
1. **Session Hydration**: Loads from `sessionStorage` if available; otherwise calls `GET /api/interview/{id}`. Displays an error card with a link to `/` and a retry action if the session does not exist.
2. **InterviewHeader**: Shows topic, difficulty `Badge`, live status `Badge` (`In Progress` / `Completed`), `Question X of Y`, live `MM:SS` timer (paused upon completion), and `End Interview` button.
3. **MessageList & MessageBubble**:
   - Renders AI interviewer and candidate turns with clear visual distinction and `aria-live="polite"`.
   - AI output is rendered strictly as plain React text (`whitespace-pre-wrap break-words`)—no `dangerouslySetInnerHTML`.
   - Auto-scrolls to the newest message or the `"AI Interviewer is thinking..."` loading indicator.
4. **AnswerComposer & Concurrency Safety**:
   - Multiline `Textarea` (`maxLength={5000}`) with character counter and `Ctrl/Cmd + Enter` submission shortcut.
   - Uses both `isSubmitting` state and a synchronous `submitLockRef` plus a per-draft `client_message_id` so rapid double-clicks cannot double-submit and retries remain idempotent.
   - **Input Preservation**: On any recoverable API failure, the candidate's draft remains intact inside the `Textarea`, accompanied by an inline error banner and **Retry** button.
   - **Completion Lock**: When `is_complete === true` (natural completion or limit reached) or the user confirms early exit via `EndInterviewDialog`, the composer is replaced by an **Interview Complete** banner and a **View Performance Report** CTA linking to `/report/[id]`.

### C. Performance Report (`/report/[id]` — `src/app/report/[id]/page.tsx`)
1. **Fetch & StrictMode Protection**: Checks `sessionStorage` for a cached report first; otherwise invokes `POST /api/report/generate` guarded by `fetchLockRef` to avoid duplicate concurrent calls under React 18 StrictMode.
2. **ScoreOverviewCard**:
   - Displays `{score} / 100`, `Progress` bar (`value={score}`), `Pass`/`Fail` semantic `Badge`, performance category (`Excellent`: 85–100, `Good`: 70–84, `Adequate`: 55–69, `Weak`: <55), and configured pass benchmark (`70/100`).
3. **EvaluationGrid**: Displays `Overall Verdict`, `Strengths`, `Weaknesses & Gaps`, and comma-separated `Recommended Revision Areas` rendered as `Badge` pills.
4. **ReportActions & Error States**:
   - Provides `Start Another Interview` (`/`) and an optional collapsible `Review Transcript` panel.
   - Distinguishes missing/invalid sessions (`404`/`422`) from transient evaluation errors (showing **Retry Evaluation**).

---

## 6. Accessibility, Security & UX Checklist

- **Accessibility**: Explicit `<label htmlFor>` bindings, `role="radiogroup"` / `role="radio"`, `role="dialog"` with `Escape` and backdrop dismissal, `role="log"` with `aria-live="polite"`, and Tailwind `focus-visible:ring-2` indicators.
- **Security**: No API keys or secrets in `frontend/`; only `NEXT_PUBLIC_API_BASE_URL` is public. All AI-generated text is rendered as escaped text nodes.
- **UI Discipline**: Reuses existing `shadcn/ui` primitives, avoids visual clutter, and contains zero hardcoded sample interview data in functional flows.

---

## 7. Automated Testing & Verification Plan

### Frontend Tests (`Vitest` + `React Testing Library`, mocking `fetch`)
- `src/__tests__/setup.test.tsx`: Custom topic validation, interview creation + `sessionStorage` persistence + navigation, error alert & retry on `startInterview` failure.
- `src/__tests__/interview.test.tsx`: Sending candidate answers, in-flight loading indicator, duplicate-submission prevention, natural completion (`is_complete: true`) locking input and navigating to report, preserving draft text + retry on `504` timeout.
- `src/__tests__/report.test.tsx`: Score, category, `Pass`/`Fail` badge, revision topic pills, and error retry recovery.

### Verification Commands
```powershell
cd frontend
npm test
npm run lint
npx tsc --noEmit
npm run build
```
