import { ClipboardCheck, MessageSquareCode, SlidersHorizontal } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

const FEATURES = [
  {
    icon: SlidersHorizontal,
    title: "Calibrated Difficulty",
    description:
      "Choose Easy for fundamentals, Medium for applied problem-solving, or Hard for architecture and system trade-offs.",
  },
  {
    icon: MessageSquareCode,
    title: "Adaptive Follow-Up Questions",
    description:
      "One focused question at a time. Strong answers move forward; partial answers trigger targeted probing without spoilers.",
  },
  {
    icon: ClipboardCheck,
    title: "Objective Rubric Evaluation",
    description:
      "Receive a 0–100 score, Pass/Fail recommendation, specific strengths, gaps, and prioritized revision topics.",
  },
];

const STEPS = [
  {
    step: "1",
    title: "Configure Your Session",
    description: "Select a core engineering topic or enter a custom domain and choose a difficulty level.",
  },
  {
    step: "2",
    title: "Answer in the Interview Room",
    description: "Respond to focused questions from the AI interviewer and end the session whenever you are ready.",
  },
  {
    step: "3",
    title: "Review Your Performance Report",
    description: "Inspect your score, verdict, strengths, weaknesses, and concrete topics to revise next.",
  },
];

export function FeaturesSection() {
  return (
    <section id="how-it-works" className="space-y-10 py-10">
      <div>
        <div className="mb-6 text-center">
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">
            Built for Focused Interview Readiness
          </h2>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Realistic interviewing discipline without hints or distractions.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {FEATURES.map((feature) => {
            const Icon = feature.icon;
            return (
              <Card key={feature.title} className="border-border/80 bg-card">
                <CardHeader className="pb-3">
                  <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-secondary text-primary">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <CardTitle className="text-lg">{feature.title}</CardTitle>
                </CardHeader>
                <CardContent>
                  <CardDescription className="text-sm leading-relaxed">
                    {feature.description}
                  </CardDescription>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>

      <Card className="border-border/80 bg-card">
        <CardHeader>
          <CardTitle className="text-xl">How It Works</CardTitle>
          <CardDescription>
            Go from setup to actionable feedback in three steps.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ol className="grid gap-6 md:grid-cols-3">
            {STEPS.map((item) => (
              <li key={item.step} className="flex gap-3.5">
                <span
                  aria-hidden="true"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground"
                >
                  {item.step}
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                    {item.description}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>
    </section>
  );
}
