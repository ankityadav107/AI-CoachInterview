"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, Loader2, Lock, Play, RotateCcw } from "lucide-react";

import { useAuth } from "@/context/AuthContext";
import { ApiClientError, startInterview } from "@/lib/api";
import { logAction, logClientError } from "@/lib/telemetry";
import {
  CUSTOM_TOPIC_VALUE,
  DIFFICULTY_OPTIONS,
  PREDEFINED_TOPICS,
  saveStoredSession,
} from "@/lib/constants";
import { cn } from "@/lib/utils";
import type { DifficultyLevel } from "@/types/interview";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface InterviewSetupCardProps {
  selectedTopicOption: string;
  onTopicOptionChange: (value: string) => void;
  topicTriggerRef?: React.RefObject<HTMLButtonElement>;
}

function createMessageId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function InterviewSetupCard({
  selectedTopicOption,
  onTopicOptionChange,
  topicTriggerRef,
}: InterviewSetupCardProps) {
  const router = useRouter();
  const { isAuthenticated, isLoading } = useAuth();
  const [customTopic, setCustomTopic] = useState("");
  const [difficulty, setDifficulty] = useState<DifficultyLevel>("Medium");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [errorRefId, setErrorRefId] = useState<string | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const submitLockRef = useRef(false);

  const isCustomSelected = selectedTopicOption === CUSTOM_TOPIC_VALUE;
  const resolvedTopic = isCustomSelected
    ? customTopic.trim().replace(/\s+/g, " ")
    : selectedTopicOption;

  function validateConfig(): string | null {
    if (!selectedTopicOption) {
      return "Please select an interview topic.";
    }
    if (isCustomSelected) {
      if (resolvedTopic.length < 2) {
        return "Custom topic must be at least 2 characters long.";
      }
      if (resolvedTopic.length > 100) {
        return "Custom topic must be 100 characters or fewer.";
      }
    }
    if (!difficulty) {
      return "Please select a difficulty level.";
    }
    return null;
  }

  async function handleStartInterview() {
    if (isLoading) {
      return;
    }
    if (!isAuthenticated) {
      router.push("/login?next=/");
      return;
    }
    if (submitLockRef.current || isStarting) {
      return;
    }

    const errorMsg = validateConfig();
    if (errorMsg) {
      setValidationError(errorMsg);
      setApiError(null);
      setErrorRefId(null);
      logClientError("validation_error", "start_interview_setup", errorMsg, {
        metadata: { topicOption: selectedTopicOption, difficulty },
      });
      return;
    }

    setValidationError(null);
    setApiError(null);
    setErrorRefId(null);
    submitLockRef.current = true;
    setIsStarting(true);

    logAction("start_interview_clicked", "Starting technical interview", {
      metadata: { topic: resolvedTopic, difficulty },
    });

    try {
      const response = await startInterview({
        topic: resolvedTopic,
        difficulty,
      });

      logAction("start_interview_succeeded", "Interview started", {
        interviewId: response.interview_id,
        metadata: { topic: response.topic, difficulty: response.difficulty },
      });

      saveStoredSession({
        interview_id: response.interview_id,
        topic: response.topic,
        difficulty: response.difficulty,
        status: response.status,
        messages: [
          {
            id: createMessageId(),
            role: "assistant",
            content: response.message,
          },
        ],
        question_count: response.question_count,
        max_questions: response.max_questions,
        max_duration_seconds: response.max_duration_seconds,
        started_at: response.started_at,
      });

      router.push(`/interview/${response.interview_id}`);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setApiError(error.message);
        setErrorRefId(error.requestId ?? null);
      } else {
        logClientError("ui_unexpected_error", "start_interview", error);
        setApiError("Could not start the interview. Please try again.");
        setErrorRefId(null);
      }
      submitLockRef.current = false;
      setIsStarting(false);
    }
  }

  function handleFormSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void handleStartInterview();
  }

  return (
    <Card id="configure" className="mx-auto max-w-3xl border-border shadow-sm">
      <CardHeader>
        <CardTitle className="text-xl sm:text-2xl">Configure Your Interview</CardTitle>
        <CardDescription>
          Pick a technical topic and difficulty level to begin your live AI coaching session.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleFormSubmit} noValidate className="space-y-6">
          <div className="space-y-2">
            <Label htmlFor="topic-select">Interview Topic</Label>
            <Select
              value={selectedTopicOption}
              onValueChange={(value) => {
                onTopicOptionChange(value);
                setValidationError(null);
                setApiError(null);
              }}
              disabled={isStarting}
            >
              <SelectTrigger id="topic-select" ref={topicTriggerRef}>
                <SelectValue placeholder="Choose a technical topic" />
              </SelectTrigger>
              <SelectContent>
                {PREDEFINED_TOPICS.map((topic) => (
                  <SelectItem key={topic} value={topic}>
                    {topic}
                  </SelectItem>
                ))}
                <SelectItem value={CUSTOM_TOPIC_VALUE}>Custom topic</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {isCustomSelected && (
            <div className="space-y-2">
              <Label htmlFor="custom-topic-input">Custom Topic</Label>
              <Input
                id="custom-topic-input"
                type="text"
                placeholder="e.g., Kubernetes Networking, GraphQL Federation, Rust Ownership"
                value={customTopic}
                maxLength={100}
                disabled={isStarting}
                aria-invalid={Boolean(validationError)}
                onChange={(e) => {
                  setCustomTopic(e.target.value);
                  if (validationError) setValidationError(null);
                }}
              />
              <p className="text-xs text-muted-foreground">
                Enter between 2 and 100 characters.
              </p>
            </div>
          )}

          <div className="space-y-2.5">
            <Label id="difficulty-group-label">Difficulty Level</Label>
            <div
              role="radiogroup"
              aria-labelledby="difficulty-group-label"
              className="grid gap-3 sm:grid-cols-3"
            >
              {DIFFICULTY_OPTIONS.map((option) => {
                const selected = difficulty === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={isStarting}
                    onClick={() => {
                      setDifficulty(option.value);
                      setValidationError(null);
                    }}
                    className={cn(
                      "flex flex-col items-start rounded-lg border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
                      selected
                        ? "border-primary bg-primary/5 ring-1 ring-primary"
                        : "border-border bg-background hover:bg-accent/50"
                    )}
                  >
                    <span className="text-sm font-semibold text-foreground">
                      {option.label}
                    </span>
                    <span className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {option.description}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {validationError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-md border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{validationError}</span>
            </div>
          )}

          {apiError && (
            <div
              role="alert"
              className="flex flex-col gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3.5 py-3 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div>
                  <span>{apiError}</span>
                  {errorRefId && (
                    <span className="mt-0.5 block font-mono text-xs opacity-80">
                      Reference ID: {errorRefId}
                    </span>
                  )}
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="shrink-0 border-destructive/40 text-destructive hover:bg-destructive/10"
                onClick={() => void handleStartInterview()}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Retry</span>
              </Button>
            </div>
          )}

          <div className="flex items-center justify-end pt-1">
            {!isLoading && !isAuthenticated ? (
              <div className="flex w-full flex-col gap-3 rounded-lg border bg-muted/40 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Lock className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>Sign in to launch and isolate your personal interview session.</span>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button asChild variant="outline" size="sm">
                    <Link href="/register">Create Account</Link>
                  </Button>
                  <Button asChild size="sm">
                    <Link href="/login">Sign In</Link>
                  </Button>
                </div>
              </div>
            ) : (
              <Button type="submit" size="lg" disabled={isStarting || isLoading} className="w-full sm:w-auto">
                {isStarting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Starting Interview...</span>
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" aria-hidden="true" />
                    <span>Begin Interview</span>
                  </>
                )}
              </Button>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
