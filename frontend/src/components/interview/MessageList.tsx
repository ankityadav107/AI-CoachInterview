"use client";

import { useEffect, useRef } from "react";
import { Bot, Loader2 } from "lucide-react";
import type { ChatMessage } from "@/types/interview";
import { MessageBubble } from "@/components/interview/MessageBubble";

interface MessageListProps {
  messages: ChatMessage[];
  isLoadingReply: boolean;
}

export function MessageList({ messages, isLoadingReply }: MessageListProps) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (bottomRef.current && typeof bottomRef.current.scrollIntoView === "function") {
      bottomRef.current.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages, isLoadingReply]);

  return (
    <div
      role="log"
      aria-live="polite"
      aria-label="Interview conversation"
      className="flex-1 space-y-4 overflow-y-auto rounded-lg border bg-muted/25 p-4 sm:p-5"
    >
      {messages.map((message) => (
        <MessageBubble key={message.id} message={message} />
      ))}

      {isLoadingReply && (
        <div className="flex w-full justify-start gap-3">
          <div
            className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border bg-secondary text-primary"
            aria-hidden="true"
          >
            <Bot className="h-4 w-4" />
          </div>
          <div className="flex items-center gap-2 rounded-lg border bg-card px-4 py-3 text-sm text-muted-foreground shadow-sm">
            <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden="true" />
            <span>AI Interviewer is thinking...</span>
          </div>
        </div>
      )}

      <div ref={bottomRef} />
    </div>
  );
}
