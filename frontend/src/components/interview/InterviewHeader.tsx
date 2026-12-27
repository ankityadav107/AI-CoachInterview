import { Clock, Flag } from "lucide-react";
import { formatDuration } from "@/lib/constants";
import type { DifficultyLevel, InterviewStatus } from "@/types/interview";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface InterviewHeaderProps {
  topic: string;
  difficulty: DifficultyLevel;
  status: InterviewStatus;
  questionCount: number;
  maxQuestions: number;
  elapsedSeconds: number;
  isBusy: boolean;
  onRequestEnd: () => void;
}

export function InterviewHeader({
  topic,
  difficulty,
  status,
  questionCount,
  maxQuestions,
  elapsedSeconds,
  isBusy,
  onRequestEnd,
}: InterviewHeaderProps) {
  const isCompleted = status === "completed";

  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-card p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">
            {topic}
          </h1>
          <Badge variant="secondary">{difficulty}</Badge>
          <Badge variant={isCompleted ? "outline" : "default"}>
            {isCompleted ? "Completed" : "In Progress"}
          </Badge>
        </div>
        <p className="text-xs text-muted-foreground">
          Question {questionCount} of {maxQuestions}
        </p>
      </div>

      <div className="flex items-center justify-between gap-3 sm:justify-end">
        <div
          className="inline-flex items-center gap-1.5 rounded-md border bg-muted/50 px-2.5 py-1.5 font-mono text-xs font-medium text-foreground"
          aria-label={`Elapsed time ${formatDuration(elapsedSeconds)}`}
        >
          <Clock className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          <span>{formatDuration(elapsedSeconds)}</span>
        </div>

        {!isCompleted && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isBusy}
            onClick={onRequestEnd}
            className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
          >
            <Flag className="h-3.5 w-3.5" aria-hidden="true" />
            <span>End Interview</span>
          </Button>
        )}
      </div>
    </div>
  );
}
