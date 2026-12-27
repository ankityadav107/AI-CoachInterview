"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertCircle, ArrowLeft, Loader2, RotateCcw } from "lucide-react";

import { ApiClientError, generateReport, getInterviewState } from "@/lib/api";
import {
  getStoredReport,
  getStoredSession,
  saveStoredReport,
} from "@/lib/constants";
import { logAction, logClientError } from "@/lib/telemetry";
import type { ChatMessage, InterviewReport } from "@/types/interview";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { EvaluationGrid } from "@/components/report/EvaluationGrid";
import { ReportActions } from "@/components/report/ReportActions";
import { ScoreOverviewCard } from "@/components/report/ScoreOverviewCard";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function ReportPage() {
  return (
    <ProtectedRoute>
      <ReportPageContent />
    </ProtectedRoute>
  );
}

function ReportPageContent() {
  const params = useParams<{ id: string }>();
  const interviewId = typeof params?.id === "string" ? params.id : "";

  const [report, setReport] = useState<InterviewReport | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isMissingSession, setIsMissingSession] = useState(false);

  const fetchLockRef = useRef(false);

  const loadReport = useCallback(
    async (forceRetry = false) => {
      if (!interviewId) {
        setError("Invalid interview ID.");
        setIsMissingSession(true);
        setIsLoading(false);
        return;
      }

      const storedSession = getStoredSession(interviewId);
      if (storedSession?.messages) {
        setMessages(storedSession.messages);
      }

      if (!forceRetry) {
        const cachedReport = getStoredReport(interviewId);
        if (cachedReport) {
          setReport(cachedReport);
          setIsLoading(false);
          setError(null);
          logAction("report_page_loaded", "Loaded cached performance report", {
            interviewId,
          });
          return;
        }
      } else {
        logAction("report_retry_clicked", "Retrying performance report generation", {
          interviewId,
        });
      }

      if (fetchLockRef.current) return;
      fetchLockRef.current = true;
      setIsLoading(true);
      setError(null);
      setIsMissingSession(false);

      try {
        const generated = await generateReport({ interview_id: interviewId });
        saveStoredReport(generated);
        setReport(generated);
        logAction("report_page_loaded", "Generated performance report", {
          interviewId,
          metadata: {
            score: generated.score,
            recommendation: generated.recommendation,
          },
        });

        if (!storedSession?.messages?.length) {
          try {
            const state = await getInterviewState(interviewId);
            setMessages(
              state.messages.map((m, idx) => ({
                id: `report-msg-${idx}-${m.role}`,
                role: m.role,
                content: m.content,
              }))
            );
          } catch {
            // Transcript review is optional; ignore secondary lookup error
          }
        }
      } catch (err) {
        if (err instanceof ApiClientError) {
          setError(
            err.requestId
              ? `${err.message} (Reference ID: ${err.requestId})`
              : err.message
          );
          setIsMissingSession(err.status === 404 || err.status === 422);
        } else {
          logClientError("ui_unexpected_error", "load_report", err, {
            interviewId,
          });
          setError("Failed to generate your performance report. Please try again.");
        }
      } finally {
        fetchLockRef.current = false;
        setIsLoading(false);
      }
    },
    [interviewId]
  );

  useEffect(() => {
    void loadReport(false);
  }, [loadReport]);

  if (isLoading) {
    return (
      <Card className="mx-auto mt-10 max-w-xl border-border shadow-sm">
        <CardContent className="flex flex-col items-center justify-center gap-3 py-14 text-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden="true" />
          <div className="space-y-1">
            <p className="text-base font-semibold text-foreground">
              Generating Your Performance Report
            </p>
            <p className="text-sm text-muted-foreground">
              Evaluating your answers across technical depth, clarity, and completeness...
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (error || !report) {
    return (
      <Card className="mx-auto mt-10 max-w-lg border-border shadow-sm">
        <CardHeader>
          <div className="flex items-center gap-2 text-destructive">
            <AlertCircle className="h-5 w-5" aria-hidden="true" />
            <CardTitle className="text-lg text-foreground">
              {isMissingSession ? "Interview Session Not Found" : "Report Generation Failed"}
            </CardTitle>
          </div>
          <CardDescription>
            {error || "Unable to retrieve the evaluation report for this session."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          {!isMissingSession && (
            <Button type="button" onClick={() => void loadReport(true)}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Retry Evaluation</span>
            </Button>
          )}
          <Button asChild variant={isMissingSession ? "default" : "outline"}>
            <Link href="/">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Start Another Interview</span>
            </Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6 pb-8">
      <ScoreOverviewCard report={report} />
      <EvaluationGrid report={report} />
      <ReportActions messages={messages} />
    </div>
  );
}
