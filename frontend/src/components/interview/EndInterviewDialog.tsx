"use client";

import { useEffect } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

interface EndInterviewDialogProps {
  open: boolean;
  isEnding: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

export function EndInterviewDialog({
  open,
  isEnding,
  error,
  onCancel,
  onConfirm,
}: EndInterviewDialogProps) {
  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !isEnding) {
        onCancel();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, isEnding, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="end-interview-title"
      aria-describedby="end-interview-desc"
      onClick={() => {
        if (!isEnding) onCancel();
      }}
    >
      <Card
        className="w-full max-w-md shadow-lg"
        onClick={(event) => event.stopPropagation()}
      >
        <CardHeader>
          <div className="mb-1 flex items-center gap-2 text-destructive">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            <CardTitle id="end-interview-title" className="text-lg text-foreground">
              End Interview Early?
            </CardTitle>
          </div>
          <CardDescription id="end-interview-desc">
            Once you end the interview, you cannot submit additional answers. You will be able
            to generate your evaluation report based on the conversation so far.
          </CardDescription>
        </CardHeader>

        {error && (
          <CardContent className="pt-0">
            <p
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {error}
            </p>
          </CardContent>
        )}

        <CardFooter className="flex justify-end gap-2.5">
          <Button
            type="button"
            variant="outline"
            disabled={isEnding}
            onClick={onCancel}
          >
            Continue Interview
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={isEnding}
            onClick={onConfirm}
          >
            {isEnding ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Ending...</span>
              </>
            ) : (
              <span>End &amp; Finish</span>
            )}
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
