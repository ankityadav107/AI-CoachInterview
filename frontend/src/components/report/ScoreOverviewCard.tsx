import { Award, CheckCircle2, XCircle } from "lucide-react";
import { getPerformanceCategory } from "@/lib/constants";
import type { InterviewReport } from "@/types/interview";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";

interface ScoreOverviewCardProps {
  report: InterviewReport;
}

export function ScoreOverviewCard({ report }: ScoreOverviewCardProps) {
  const category = report.performance_category || getPerformanceCategory(report.score);
  const isPass = report.recommendation === "Pass";

  return (
    <Card className="border-border shadow-sm">
      <CardHeader className="pb-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-2xl">Performance Report</CardTitle>
              <Badge variant="secondary">{report.topic}</Badge>
              <Badge variant="outline">{report.difficulty}</Badge>
            </div>
            <CardDescription className="mt-1">
              Structured rubric evaluation based on your full interview transcript.
            </CardDescription>
          </div>

          <div className="flex items-center gap-2">
            <Badge
              variant={isPass ? "default" : "destructive"}
              className={
                isPass
                  ? "bg-emerald-600 px-3 py-1 text-sm text-white hover:bg-emerald-600/90"
                  : "px-3 py-1 text-sm"
              }
            >
              {isPass ? (
                <CheckCircle2 className="mr-1.5 h-4 w-4" aria-hidden="true" />
              ) : (
                <XCircle className="mr-1.5 h-4 w-4" aria-hidden="true" />
              )}
              <span>{report.recommendation}</span>
            </Badge>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex items-baseline gap-2">
            <span className="text-4xl font-bold tracking-tight text-foreground">
              {report.score}
            </span>
            <span className="text-base font-medium text-muted-foreground">/ 100</span>
          </div>

          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-primary" aria-hidden="true" />
            <span className="text-sm font-medium text-foreground">
              Category:
            </span>
            <Badge variant="secondary" className="font-semibold">
              {category}
            </Badge>
          </div>
        </div>

        <Progress
          value={report.score}
          aria-label={`Interview score ${report.score} out of 100`}
          className="h-3"
        />

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>Scoring guide: 85–100 Excellent · 70–84 Good · 55–69 Adequate · &lt;55 Weak</span>
          <span>Target pass benchmark: {report.pass_threshold}/100</span>
        </div>
      </CardContent>
    </Card>
  );
}
