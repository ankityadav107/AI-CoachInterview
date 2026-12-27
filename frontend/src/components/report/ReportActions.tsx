"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronUp, PlusCircle } from "lucide-react";
import type { ChatMessage } from "@/types/interview";
import { logAction } from "@/lib/telemetry";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MessageBubble } from "@/components/interview/MessageBubble";

interface ReportActionsProps {
  messages: ChatMessage[];
}

export function ReportActions({ messages }: ReportActionsProps) {
  const [showTranscript, setShowTranscript] = useState(false);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {messages.length > 0 ? (
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              setShowTranscript((prev) => {
                const next = !prev;
                logAction("transcript_toggled", next ? "Opened transcript" : "Closed transcript");
                return next;
              })
            }
          >
            {showTranscript ? (
              <>
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
                <span>Hide Transcript</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
                <span>Review Transcript ({messages.length} messages)</span>
              </>
            )}
          </Button>
        ) : (
          <div />
        )}

        <Button asChild size="lg">
          <Link href="/">
            <PlusCircle className="h-4 w-4" aria-hidden="true" />
            <span>Start Another Interview</span>
          </Link>
        </Button>
      </div>

      {showTranscript && messages.length > 0 && (
        <Card className="border-border shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Interview Transcript</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 bg-muted/20 pt-4">
            {messages.map((message) => (
              <MessageBubble key={message.id} message={message} />
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
