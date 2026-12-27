# AI Interview Coach

An end-to-end technical interview coaching application built with **Next.js 14 (App Router)**, **TypeScript**, **Tailwind CSS**, **shadcn/ui**, **FastAPI**, and **Groq (`llama-3.3-70b-versatile`)**.

## Architecture Overview

- **`frontend/`**: Next.js 14 App Router application with:
  - `/` — Landing page & interview configuration (`Topic` including custom topics, `Difficulty`: `Easy | Medium | Hard`).
  - `/interview/[id]` — Live conversational interview room with elapsed timer, multiline answer composer, double-submit protection, error recovery with retry, and early-end confirmation.
  - `/report/[id]` — Structured evaluation report displaying score (`/100`), progress bar, performance tier (`Excellent`, `Good`, `Adequate`, `Weak`), `Pass`/`Fail` badge, strengths, weaknesses, revision topics, verdict, and optional transcript review.
  - `src/lib/api.ts` — Centralized typed API client reading `NEXT_PUBLIC_API_BASE_URL`.
- **`backend/`**: FastAPI service with:
  - `services/llm_service.py` — Groq SDK integration (`llama-3.3-70b-versatile`) for adaptive interviewing and structured JSON report generation.
  - `services/session_store.py` — Thread/async-safe in-memory session store with per-session locking and idempotent `client_message_id` caching.
  - `routers/interview.py` — `POST /api/interview/start`, `GET /api/interview/{id}`, `POST /api/interview/message`, `POST /api/interview/end`.
  - `routers/report.py` — `POST /api/report/generate`.
  - `main.py` — App initialization, CORS configuration, global safe error handling, and `GET /health`.

## Environment Configuration

### Backend (`backend/.env`)

Copy `backend/.env.example` to `backend/.env` and set your Groq API key:

```env
GROQ_API_KEY=your_groq_api_key_here
GROQ_MODEL=openai/gpt-oss-120b
MAX_INTERVIEW_QUESTIONS=8
MAX_INTERVIEW_DURATION_SECONDS=1800
PASS_SCORE_THRESHOLD=70
CORS_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
CORS_ORIGIN_REGEX=^https://ai-coach-interview(-[a-z0-9-]+)?\.vercel\.app$
```

### Frontend (`frontend/.env.local`)

Copy `frontend/.env.example` to `frontend/.env.local`:

```env
NEXT_PUBLIC_API_BASE_URL=http://localhost:8000
```

## Local Setup & Startup

### 1. Start the Backend (FastAPI)

```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn main:app --reload --port 8000
```

### 2. Start the Frontend (Next.js)

```powershell
cd frontend
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Running Tests & Verification

### Backend Tests

```powershell
backend\.venv\Scripts\python.exe -m unittest discover -s backend\tests -v
```

### Frontend Tests, Lint, Typecheck & Build

```powershell
cd frontend
npm test
npm run lint
npx tsc --noEmit
npm run build
```

## MVP Scope & Known Limitations

- **In-memory session & user state**: User accounts, auth revocation state, interviews, and generated reports are held in process memory (`backend/services/auth_store.py`, `backend/services/session_store.py`) and reset on backend restart. Persistent LevelDB storage and interview history are planned in Feature 2 (`feat/interview-history-persistence`).
- **Authentication**: Account registration, login, logout, rate-limiting, Bearer session verification, and per-user session isolation (`POST /api/auth/*`) are active across all interview and report endpoints.
