"use client";

import { AlertCircle, ArrowRight, CheckCircle2, Loader2, RotateCcw, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface AnswerComposerProps {
  draft: string;
  onDraftChange: (value: string) => void;
  onSubmit: () => void;
  onRetry: () => void;
  onViewReport: () => void;
  isSubmitting: boolean;
  isCompleted: boolean;
  error: string | null;
  canRetry: boolean;
}

export function AnswerComposer({
  draft,
  onDraftChange,
  onSubmit,
  onRetry,
  onViewReport,
  isSubmitting,
  isCompleted,
  error,
  canRetry,
}: AnswerComposerProps) {
  if (isCompleted) {
    return (
      <div className="flex flex-col gap-3 rounded-lg border border-emerald-500/30 bg-emerald-50/70 p-4 dark:bg-emerald-950/20 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5">
          <CheckCircle2
            className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400"
            aria-hidden="true"
          />
          <div>
            <p className="text-sm font-semibold text-foreground">
              Interview Complete
            </p>
            <p className="text-xs text-muted-foreground">
              Your conversation has concluded. Generate and inspect your detailed performance report.
            </p>
          </div>
        </div>
        <Button type="button" onClick={onViewReport} className="shrink-0">
          <span>View Performance Report</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    );
  }

  const trimmedLength = draft.trim().length;
  const isSubmitDisabled = isSubmitting || trimmedLength === 0;

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      if (!isSubmitDisabled) {
        onSubmit();
      }
    }
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!isSubmitDisabled) {
          onSubmit();
        }
      }}
      className="space-y-3 rounded-lg border bg-card p-4 shadow-sm"
    >
      {error && (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
          {canRetry && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isSubmitting}
              onClick={onRetry}
              className="shrink-0 border-destructive/40 text-destructive hover:bg-destructive/10"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Retry</span>
            </Button>
          )}
        </div>
      )}

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor="candidate-answer-input">Your Answer</Label>
          <span className="text-xs text-muted-foreground">
            {draft.length} / 5000
          </span>
        </div>
        <Textarea
          id="candidate-answer-input"
          placeholder="Write a clear, structured technical response..."
          rows={4}
          maxLength={5000}
          value={draft}
          disabled={isSubmitting}
          onChange={(event) => onDraftChange(event.target.value)}
          onKeyDown={handleKeyDown}
          className="resize-y"
        />
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground">
          Press <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-[11px]">Ctrl</kbd> +{" "}
          <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-[11px]">Enter</kbd> to submit
        </p>
        <Button type="submit" disabled={isSubmitDisabled} className="w-full sm:w-auto">
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Submitting...</span>
            </>
          ) : (
            <>
              <Send className="h-4 w-4" aria-hidden="true" />
              <span>Submit Answer</span>
            </>
          )}
        </Button>
      </div>
    </form>
  );
}
