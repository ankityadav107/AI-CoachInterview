"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, RotateCcw } from "lucide-react";
import { logClientError } from "@/lib/telemetry";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function RouteErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    logClientError("react_error_boundary", "route_render", error, {
      metadata: error.digest ? { digest: error.digest } : undefined,
    });
  }, [error]);

  return (
    <Card className="mx-auto mt-10 max-w-lg border-border shadow-sm">
      <CardHeader>
        <div className="flex items-center gap-2 text-destructive">
          <AlertCircle className="h-5 w-5" aria-hidden="true" />
          <CardTitle className="text-lg text-foreground">
            Something Went Wrong
          </CardTitle>
        </div>
        <CardDescription>
          An unexpected application error occurred and has been logged for diagnosis.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-3">
        <Button type="button" onClick={() => reset()}>
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          <span>Try Again</span>
        </Button>
        <Button asChild variant="outline">
          <Link href="/">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to Home</span>
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}
