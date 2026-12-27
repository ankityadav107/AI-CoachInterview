import type {
  DifficultyLevel,
  InterviewReport,
  PerformanceCategory,
  StoredInterviewSession,
} from "@/types/interview";

export const PREDEFINED_TOPICS = [
  "JavaScript",
  "TypeScript",
  "React",
  "Next.js",
  "Python",
  "Node.js",
  "FastAPI",
  "PostgreSQL",
  "Data Structures and Algorithms",
  "System Design",
  "Distributed Systems",
  "AI Engineering",
  "DevOps",
] as const;

export const CUSTOM_TOPIC_VALUE = "__custom__";

export const DIFFICULTY_OPTIONS: Array<{
  value: DifficultyLevel;
  label: string;
  description: string;
}> = [
  {
    value: "Easy",
    label: "Easy",
    description: "Fundamentals, core concepts, and definitions",
  },
  {
    value: "Medium",
    label: "Medium",
    description: "Applied understanding and practical problem-solving",
  },
  {
    value: "Hard",
    label: "Hard",
    description: "Deep expertise, architecture, and system trade-offs",
  },
];

export const DEFAULT_PASS_THRESHOLD = 70;

export function getPerformanceCategory(score: number): PerformanceCategory {
  if (score >= 85) return "Excellent";
  if (score >= 70) return "Good";
  if (score >= 55) return "Adequate";
  return "Weak";
}

export function formatDuration(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safeSeconds / 60);
  const secs = safeSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function parseRevisionAreas(revisionAreas: string): string[] {
  return revisionAreas
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

const SESSION_KEY_PREFIX = "ai_coach_interview_session_";
const REPORT_KEY_PREFIX = "ai_coach_interview_report_";

export function saveStoredSession(session: StoredInterviewSession): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      `${SESSION_KEY_PREFIX}${session.interview_id}`,
      JSON.stringify(session)
    );
  } catch {
    // Ignore storage quota or private mode errors
  }
}

export function getStoredSession(interviewId: string): StoredInterviewSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(`${SESSION_KEY_PREFIX}${interviewId}`);
    if (!raw) return null;
    return JSON.parse(raw) as StoredInterviewSession;
  } catch {
    return null;
  }
}

export function saveStoredReport(report: InterviewReport): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      `${REPORT_KEY_PREFIX}${report.interview_id}`,
      JSON.stringify(report)
    );
  } catch {
    // Ignore storage quota or private mode errors
  }
}

export function getStoredReport(interviewId: string): InterviewReport | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(`${REPORT_KEY_PREFIX}${interviewId}`);
    if (!raw) return null;
    return JSON.parse(raw) as InterviewReport;
  } catch {
    return null;
  }
}
