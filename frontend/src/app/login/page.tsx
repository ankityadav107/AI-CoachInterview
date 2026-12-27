"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, Loader2, LogIn } from "lucide-react";

import { useAuth } from "@/context/AuthContext";
import { ApiClientError } from "@/lib/api";
import { sanitizeNextPath } from "@/lib/auth";
import { logClientError } from "@/lib/telemetry";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login, isAuthenticated, isLoading } = useAuth();

  const nextPath = sanitizeNextPath(searchParams.get("next"));
  const reason = searchParams.get("reason");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [errorRefId, setErrorRefId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      router.replace(nextPath);
    }
  }, [isAuthenticated, isLoading, nextPath, router]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLockRef.current || isSubmitting) return;

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(trimmedEmail)) {
      const msg = "Please enter a valid email address.";
      setValidationError(msg);
      setApiError(null);
      logClientError("validation_error", "login_form", msg);
      return;
    }
    if (!password) {
      const msg = "Please enter your password.";
      setValidationError(msg);
      setApiError(null);
      logClientError("validation_error", "login_form", msg);
      return;
    }

    submitLockRef.current = true;
    setValidationError(null);
    setApiError(null);
    setErrorRefId(null);
    setIsSubmitting(true);

    try {
      await login({ email: trimmedEmail, password });
      router.push(nextPath);
    } catch (error) {
      submitLockRef.current = false;
      if (error instanceof ApiClientError) {
        setApiError(error.message);
        setErrorRefId(error.requestId ?? null);
      } else {
        setApiError("Unable to sign in right now. Please try again.");
      }
      setIsSubmitting(false);
    }
  }

  return (
    <Card className="mx-auto mt-8 max-w-md border-border shadow-sm">
      <CardHeader>
        <CardTitle className="text-2xl">Sign In</CardTitle>
        <CardDescription>
          Sign in to start technical interviews and access your private evaluation reports.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {reason === "expired" && (
          <div
            role="status"
            className="rounded-md border border-amber-500/40 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
          >
            Your session has expired. Please sign in again to continue.
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="login-email">Email</Label>
            <Input
              id="login-email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              disabled={isSubmitting}
              aria-required="true"
              aria-invalid={Boolean(validationError || apiError)}
              aria-describedby={validationError || apiError ? "login-form-error" : undefined}
              onChange={(e) => {
                setEmail(e.target.value);
                if (validationError) setValidationError(null);
                if (apiError) setApiError(null);
              }}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="login-password">Password</Label>
            <Input
              id="login-password"
              type="password"
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              disabled={isSubmitting}
              aria-required="true"
              aria-invalid={Boolean(validationError || apiError)}
              aria-describedby={validationError || apiError ? "login-form-error" : undefined}
              onChange={(e) => {
                setPassword(e.target.value);
                if (validationError) setValidationError(null);
                if (apiError) setApiError(null);
              }}
            />
          </div>

          {(validationError || apiError) && (
            <div
              id="login-form-error"
              role="alert"
              className="flex items-start gap-2.5 rounded-md border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <span>{validationError || apiError}</span>
                {errorRefId && (
                  <span className="mt-0.5 block font-mono text-xs opacity-80">
                    Reference ID: {errorRefId}
                  </span>
                )}
              </div>
            </div>
          )}

          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Signing In...</span>
              </>
            ) : (
              <>
                <LogIn className="h-4 w-4" aria-hidden="true" />
                <span>Sign In</span>
              </>
            )}
          </Button>
        </form>
      </CardContent>
      <CardFooter className="justify-center border-t pt-4 text-sm text-muted-foreground">
        <span>
          Don&apos;t have an account?{" "}
          <Link
            href={
              nextPath !== "/"
                ? `/register?next=${encodeURIComponent(nextPath)}`
                : "/register"
            }
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            Create one
          </Link>
        </span>
      </CardFooter>
    </Card>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[50vh] items-center justify-center text-sm text-muted-foreground">
          Loading sign-in form...
        </div>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
