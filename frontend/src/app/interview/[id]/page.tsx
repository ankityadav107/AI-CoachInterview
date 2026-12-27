"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";

import {
  ApiClientError,
  endInterview,
  getInterviewState,
  sendInterviewMessage,
} from "@/lib/api";
import { getStoredSession, saveStoredSession } from "@/lib/constants";
import { logAction, logClientError } from "@/lib/telemetry";
import type { ChatMessage, StoredInterviewSession } from "@/types/interview";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { AnswerComposer } from "@/components/interview/AnswerComposer";
import { EndInterviewDialog } from "@/components/interview/EndInterviewDialog";
import { InterviewHeader } from "@/components/interview/InterviewHeader";
import { MessageList } from "@/components/interview/MessageList";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

function makeMessageId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function computeElapsedFromIso(startedAtIso: string): number {
  const parsed = Date.parse(startedAtIso);
  if (Number.isNaN(parsed)) return 0;
  return Math.max(0, Math.floor((Date.now() - parsed) / 1000));
}

export default function InterviewRoomPage() {
  return (
    <ProtectedRoute>
      <InterviewRoomContent />
    </ProtectedRoute>
  );
}

function InterviewRoomContent() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const interviewId = typeof params?.id === "string" ? params.id : "";

  const [session, setSession] = useState<StoredInterviewSession | null>(null);
  const [isHydrating, setIsHydrating] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [draft, setDraft] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [canRetrySubmit, setCanRetrySubmit] = useState(false);

  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [showEndDialog, setShowEndDialog] = useState(false);
  const [isEnding, setIsEnding] = useState(false);
  const [endError, setEndError] = useState<string | null>(null);

  const submitLockRef = useRef(false);
  const pendingClientMsgIdRef = useRef<string | null>(null);

  const hydrateSession = useCallback(async () => {
    if (!interviewId) {
      setLoadError("Invalid interview session URL.");
      setIsHydrating(false);
      return;
    }

    const stored = getStoredSession(interviewId);
    if (stored) {
      setSession(stored);
      setElapsedSeconds(computeElapsedFromIso(stored.started_at));
      setLoadError(null);
      setIsHydrating(false);
      logAction("interview_room_loaded", "Hydrated interview room from session storage", {
        interviewId: stored.interview_id,
      });
      return;
    }

    setIsHydrating(true);
    setLoadError(null);
    try {
      const remote = await getInterviewState(interviewId);
      const hydrated: StoredInterviewSession = {
        interview_id: remote.interview_id,
        topic: remote.topic,
        difficulty: remote.difficulty,
        status: remote.status,
        messages: remote.messages.map((m, idx) => ({
          id: `hydrated-${idx}-${m.role}`,
          role: m.role,
          content: m.content,
        })),
        question_count: remote.question_count,
        max_questions: remote.max_questions,
        max_duration_seconds: remote.max_duration_seconds,
        started_at: remote.started_at,
      };
      saveStoredSession(hydrated);
      setSession(hydrated);
      setElapsedSeconds(remote.elapsed_seconds);
      logAction("interview_room_loaded", "Hydrated interview room from backend", {
        interviewId: hydrated.interview_id,
      });
    } catch (error) {
      if (error instanceof ApiClientError) {
        setLoadError(
          error.requestId
            ? `${error.message} (Reference ID: ${error.requestId})`
            : error.message
        );
      } else {
        logClientError("ui_unexpected_error", "hydrate_interview_session", error, {
          interviewId,
        });
        setLoadError("Unable to load this interview session.");
      }
    } finally {
      setIsHydrating(false);
    }
  }, [interviewId]);

  useEffect(() => {
    void hydrateSession();
  }, [hydrateSession]);

  useEffect(() => {
    if (!session || session.status === "completed") return;

    const timer = window.setInterval(() => {
      setElapsedSeconds(computeElapsedFromIso(session.started_at));
    }, 1000);

    return () => window.clearInterval(timer);
  }, [session]);

  async function handleSendAnswer() {
    if (!session || session.status === "completed") return;
    if (submitLockRef.current || isSubmitting) return;

    const trimmed = draft.trim();
    if (!trimmed) return;

    if (!pendingClientMsgIdRef.current) {
      pendingClientMsgIdRef.current = makeMessageId();
    }
    const clientMessageId = pendingClientMsgIdRef.current;

    submitLockRef.current = true;
    setIsSubmitting(true);
    setSubmitError(null);
    setCanRetrySubmit(false);

    logAction("submit_answer_clicked", "Submitting candidate answer", {
      interviewId: session.interview_id,
      metadata: { questionCount: session.question_count, answerLength: trimmed.length },
    });

    try {
      const res = await sendInterviewMessage({
        interview_id: session.interview_id,
        answer: trimmed,
        client_message_id: clientMessageId,
      });

      const userMessage: ChatMessage = {
        id: makeMessageId(),
        role: "user",
        content: trimmed,
      };
      const assistantMessage: ChatMessage = {
        id: makeMessageId(),
        role: "assistant",
        content: res.message,
      };

      const updated: StoredInterviewSession = {
        ...session,
        status: res.status,
        question_count: res.question_count,
        max_questions: res.max_questions,
        messages: [...session.messages, userMessage, assistantMessage],
      };

      saveStoredSession(updated);
      setSession(updated);
      setElapsedSeconds(res.elapsed_seconds);
      setDraft("");
      pendingClientMsgIdRef.current = null;
      logAction("submit_answer_succeeded", "Received AI interviewer response", {
        interviewId: session.interview_id,
        metadata: { isComplete: res.is_complete, questionCount: res.question_count },
      });
    } catch (error) {
      if (error instanceof ApiClientError) {
        setSubmitError(
          error.requestId
            ? `${error.message} (Reference ID: ${error.requestId})`
            : error.message
        );
        setCanRetrySubmit(error.retryable);
        if (error.status === 409 && error.message.toLowerCase().includes("completed")) {
          const completedSession: StoredInterviewSession = {
            ...session,
            status: "completed",
          };
          saveStoredSession(completedSession);
          setSession(completedSession);
        }
      } else {
        logClientError("ui_unexpected_error", "submit_answer", error, {
          interviewId: session.interview_id,
        });
        setSubmitError("Failed to submit your answer. Please try again.");
        setCanRetrySubmit(true);
      }
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  }

  async function handleConfirmEnd() {
    if (!session || isEnding) return;
    setIsEnding(true);
    setEndError(null);

    logAction("end_interview_confirmed", "Confirming early interview end", {
      interviewId: session.interview_id,
    });

    try {
      const res = await endInterview({ interview_id: session.interview_id });
      const updated: StoredInterviewSession = {
        ...session,
        status: res.status,
      };
      saveStoredSession(updated);
      setSession(updated);
      setElapsedSeconds(res.elapsed_seconds);
      setShowEndDialog(false);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setEndError(
          error.requestId
            ? `${error.message} (Reference ID: ${error.requestId})`
            : error.message
        );
      } else {
        logClientError("ui_unexpected_error", "end_interview", error, {
          interviewId: session.interview_id,
        });
        setEndError("Unable to end the interview right now. Please try again.");
      }
    } finally {
      setIsEnding(false);
    }
  }

  if (isHydrating) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden="true" />
          <span>Loading interview session...</span>
        </div>
      </div>
    );
  }

  if (loadError || !session) {
    return (
      <Card className="mx-auto mt-8 max-w-lg border-border shadow-sm">
        <CardHeader>
          <div className="flex items-center gap-2 text-destructive">
            <AlertCircle className="h-5 w-5" aria-hidden="true" />
            <CardTitle className="text-lg text-foreground">
              Interview Session Unavailable
            </CardTitle>
          </div>
          <CardDescription>
            {loadError || "This interview session could not be found or has expired."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          <Button asChild>
            <Link href="/">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Start a New Interview</span>
            </Link>
          </Button>
          {interviewId && (
            <Button type="button" variant="outline" onClick={() => void hydrateSession()}>
              Retry Loading
            </Button>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="flex h-[calc(100vh-8.5rem)] min-h-[540px] flex-col gap-4">
      <InterviewHeader
        topic={session.topic}
        difficulty={session.difficulty}
        status={session.status}
        questionCount={session.question_count}
        maxQuestions={session.max_questions}
        elapsedSeconds={elapsedSeconds}
        isBusy={isSubmitting || isEnding}
        onRequestEnd={() => {
          setEndError(null);
          setShowEndDialog(true);
          logAction("end_interview_dialog_opened", "Opened end interview confirmation", {
            interviewId: session.interview_id,
          });
        }}
      />

      <MessageList messages={session.messages} isLoadingReply={isSubmitting} />

      <AnswerComposer
        draft={draft}
        onDraftChange={(value) => {
          setDraft(value);
          if (pendingClientMsgIdRef.current) {
            pendingClientMsgIdRef.current = null;
          }
        }}
        onSubmit={() => void handleSendAnswer()}
        onRetry={() => {
          logAction("submit_answer_retried", "Retrying failed answer submission", {
            interviewId: session.interview_id,
          });
          void handleSendAnswer();
        }}
        onViewReport={() => {
          logAction("view_report_clicked", "Navigating to performance report", {
            interviewId: session.interview_id,
          });
          router.push(`/report/${session.interview_id}`);
        }}
        isSubmitting={isSubmitting}
        isCompleted={session.status === "completed"}
        error={submitError}
        canRetry={canRetrySubmit}
      />

      <EndInterviewDialog
        open={showEndDialog}
        isEnding={isEnding}
        error={endError}
        onCancel={() => {
          logAction("end_interview_cancelled", "Cancelled early interview end", {
            interviewId: session.interview_id,
          });
          setShowEndDialog(false);
        }}
        onConfirm={() => void handleConfirmEnd()}
      />
    </div>
  );
}
