import { PREDEFINED_TOPICS } from "@/lib/constants";
import { logAction } from "@/lib/telemetry";
import { Button } from "@/components/ui/button";

interface TopicPreviewGridProps {
  selectedTopic: string;
  onSelectTopic: (topic: string) => void;
}

export function TopicPreviewGrid({
  selectedTopic,
  onSelectTopic,
}: TopicPreviewGridProps) {
  return (
    <section className="py-6" aria-labelledby="supported-topics-heading">
      <div className="mb-4 text-center">
        <h2
          id="supported-topics-heading"
          className="text-lg font-semibold tracking-tight text-foreground"
        >
          Supported Interview Topics
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Click any topic below to pre-select it, or enter a custom topic above.
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {PREDEFINED_TOPICS.map((topic) => {
          const isActive = selectedTopic === topic;
          return (
            <Button
              key={topic}
              type="button"
              variant={isActive ? "default" : "outline"}
              size="sm"
              className="rounded-full"
              onClick={() => {
                logAction("topic_pill_selected", `Selected topic pill: ${topic}`, {
                  metadata: { topic },
                });
                onSelectTopic(topic);
              }}
            >
              {topic}
            </Button>
          );
        })}
      </div>
    </section>
  );
}
