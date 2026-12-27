"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, Loader2, UserPlus } from "lucide-react";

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

function RegisterFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { register, isAuthenticated, isLoading } = useAuth();

  const nextPath = sanitizeNextPath(searchParams.get("next"));

  const [name, setName] = useState("");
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

    const trimmedName = name.trim().replace(/\s+/g, " ");
    const trimmedEmail = email.trim();

    if (trimmedName.length < 2 || trimmedName.length > 80) {
      const msg = "Full name must be between 2 and 80 characters.";
      setValidationError(msg);
      setApiError(null);
      logClientError("validation_error", "register_form", msg);
      return;
    }
    if (!trimmedEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(trimmedEmail)) {
      const msg = "Please enter a valid email address.";
      setValidationError(msg);
      setApiError(null);
      logClientError("validation_error", "register_form", msg);
      return;
    }
    if (
      password.length < 8 ||
      password.length > 128 ||
      !/[A-Za-z]/.test(password) ||
      !/\d/.test(password)
    ) {
      const msg =
        "Password must be at least 8 characters and include at least one letter and one number.";
      setValidationError(msg);
      setApiError(null);
      logClientError("validation_error", "register_form", msg);
      return;
    }

    submitLockRef.current = true;
    setValidationError(null);
    setApiError(null);
    setErrorRefId(null);
    setIsSubmitting(true);

    try {
      await register({ name: trimmedName, email: trimmedEmail, password });
      router.push(nextPath);
    } catch (error) {
      submitLockRef.current = false;
      if (error instanceof ApiClientError) {
        setApiError(error.message);
        setErrorRefId(error.requestId ?? null);
      } else {
        setApiError("Unable to create account right now. Please try again.");
      }
      setIsSubmitting(false);
    }
  }

  return (
    <Card className="mx-auto mt-8 max-w-md border-border shadow-sm">
      <CardHeader>
        <CardTitle className="text-2xl">Create Account</CardTitle>
        <CardDescription>
          Create your private AI Interview Coach account to track sessions and reports.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="register-name">Full Name</Label>
            <Input
              id="register-name"
              type="text"
              autoComplete="name"
              placeholder="Alex Candidate"
              value={name}
              disabled={isSubmitting}
              aria-required="true"
              aria-invalid={Boolean(validationError || apiError)}
              aria-describedby={validationError || apiError ? "register-form-error" : undefined}
              onChange={(e) => {
                setName(e.target.value);
                if (validationError) setValidationError(null);
                if (apiError) setApiError(null);
              }}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="register-email">Email</Label>
            <Input
              id="register-email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              disabled={isSubmitting}
              aria-required="true"
              aria-invalid={Boolean(validationError || apiError)}
              aria-describedby={validationError || apiError ? "register-form-error" : undefined}
              onChange={(e) => {
                setEmail(e.target.value);
                if (validationError) setValidationError(null);
                if (apiError) setApiError(null);
              }}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="register-password">Password</Label>
            <Input
              id="register-password"
              type="password"
              autoComplete="new-password"
              placeholder="At least 8 characters with letters & numbers"
              value={password}
              disabled={isSubmitting}
              aria-required="true"
              aria-invalid={Boolean(validationError || apiError)}
              aria-describedby={
                validationError || apiError
                  ? "register-password-hint register-form-error"
                  : "register-password-hint"
              }
              onChange={(e) => {
                setPassword(e.target.value);
                if (validationError) setValidationError(null);
                if (apiError) setApiError(null);
              }}
            />
            <p id="register-password-hint" className="text-xs text-muted-foreground">
              Use 8–128 characters with at least one letter and one number.
            </p>
          </div>

          {(validationError || apiError) && (
            <div
              id="register-form-error"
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
                <span>Creating Account...</span>
              </>
            ) : (
              <>
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                <span>Create Account</span>
              </>
            )}
          </Button>
        </form>
      </CardContent>
      <CardFooter className="justify-center border-t pt-4 text-sm text-muted-foreground">
        <span>
          Already have an account?{" "}
          <Link
            href={
              nextPath !== "/"
                ? `/login?next=${encodeURIComponent(nextPath)}`
                : "/login"
            }
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            Sign in
          </Link>
        </span>
      </CardFooter>
    </Card>
  );
}

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[50vh] items-center justify-center text-sm text-muted-foreground">
          Loading registration form...
        </div>
      }
    >
      <RegisterFormContent />
    </Suspense>
  );
}
