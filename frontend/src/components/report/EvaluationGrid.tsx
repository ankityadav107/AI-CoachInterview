import { AlertTriangle, BookOpen, CheckCircle2, FileText } from "lucide-react";
import { parseRevisionAreas } from "@/lib/constants";
import type { InterviewReport } from "@/types/interview";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

interface EvaluationGridProps {
  report: InterviewReport;
}

export function EvaluationGrid({ report }: EvaluationGridProps) {
  const revisionTopics = parseRevisionAreas(report.revision_areas);

  return (
    <div className="space-y-4">
      <Card className="border-border shadow-sm">
        <CardHeader className="pb-2.5">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-primary" aria-hidden="true" />
            <CardTitle className="text-base">Overall Verdict</CardTitle>
          </div>
        </CardHeader>
        <CardContent>
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
            {report.verdict}
          </p>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="border-border shadow-sm">
          <CardHeader className="pb-2.5">
            <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <CardTitle className="text-base text-foreground">Strengths</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
              {report.strengths}
            </p>
          </CardContent>
        </Card>

        <Card className="border-border shadow-sm">
          <CardHeader className="pb-2.5">
            <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              <CardTitle className="text-base text-foreground">
                Weaknesses &amp; Gaps
              </CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
              {report.weaknesses}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card className="border-border shadow-sm">
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-primary" aria-hidden="true" />
            <CardTitle className="text-base">Recommended Revision Areas</CardTitle>
          </div>
        </CardHeader>
        <CardContent>
          {revisionTopics.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {revisionTopics.map((topic, index) => (
                <Badge key={`${topic}-${index}`} variant="secondary" className="px-3 py-1 text-xs">
                  {topic}
                </Badge>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{report.revision_areas}</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
