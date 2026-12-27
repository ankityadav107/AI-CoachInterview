import { ArrowRight, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface HeroSectionProps {
  onStartClick: () => void;
}

export function HeroSection({ onStartClick }: HeroSectionProps) {
  return (
    <section className="py-10 sm:py-14">
      <div className="mx-auto max-w-3xl text-center">
        <Badge variant="secondary" className="mb-4 px-3 py-1 text-xs font-medium">
          <Sparkles className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
          Adaptive Technical Interview Practice
        </Badge>
        <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-5xl">
          Sharpen Your Technical Interviews with Real-Time AI Coaching
        </h1>
        <p className="mt-4 text-base leading-relaxed text-muted-foreground sm:text-lg">
          Practice realistic, one-question-at-a-time technical interviews tailored to your
          chosen topic and difficulty. Receive targeted follow-ups while you answer and a
          structured evaluation report when you finish.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <Button size="lg" onClick={onStartClick}>
            <span>Start Interview</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button asChild variant="outline" size="lg">
            <a href="#how-it-works">How It Works</a>
          </Button>
        </div>
      </div>
    </section>
  );
}
