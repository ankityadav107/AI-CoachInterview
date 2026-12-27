import { Bot, User } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ChatMessage } from "@/types/interview";

interface MessageBubbleProps {
  message: ChatMessage;
}

export function MessageBubble({ message }: MessageBubbleProps) {
  const isAssistant = message.role === "assistant";

  return (
    <div
      className={cn(
        "flex w-full gap-3",
        isAssistant ? "justify-start" : "justify-end"
      )}
    >
      {isAssistant && (
        <div
          className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border bg-secondary text-primary"
          aria-hidden="true"
        >
          <Bot className="h-4 w-4" />
        </div>
      )}

      <div
        className={cn(
          "max-w-[85%] rounded-lg px-4 py-3 text-sm leading-relaxed shadow-sm sm:max-w-[78%]",
          isAssistant
            ? "border bg-card text-card-foreground"
            : "bg-primary text-primary-foreground"
        )}
      >
        <div
          className={cn(
            "mb-1 text-[11px] font-semibold uppercase tracking-wide",
            isAssistant ? "text-muted-foreground" : "text-primary-foreground/80"
          )}
        >
          {isAssistant ? "AI Interviewer" : "You"}
        </div>
        <p className="whitespace-pre-wrap break-words">{message.content}</p>
      </div>

      {!isAssistant && (
        <div
          className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"
          aria-hidden="true"
        >
          <User className="h-4 w-4" />
        </div>
      )}
    </div>
  );
}
