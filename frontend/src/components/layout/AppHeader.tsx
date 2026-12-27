"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BrainCircuit, LogIn, LogOut, PlusCircle, User } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";

export function AppHeader() {
  const pathname = usePathname();
  const isHome = pathname === "/";
  const { user, isAuthenticated, isLoading, isLoggingOut, logout } = useAuth();

  return (
    <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link
          href="/"
          className="flex items-center gap-2.5 rounded-md font-semibold tracking-tight text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
            <BrainCircuit className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="text-base sm:text-lg">AI Interview Coach</span>
        </Link>

        <nav aria-label="Primary navigation" className="flex items-center gap-2 sm:gap-3">
          {!isLoading && isAuthenticated && user ? (
            <>
              <span
                className="hidden items-center gap-1.5 rounded-full border bg-muted/50 px-3 py-1 text-xs font-medium text-foreground sm:inline-flex"
                title={user.email}
              >
                <User className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                <span className="max-w-[140px] truncate">{user.name}</span>
              </span>
              {!isHome && (
                <Button asChild variant="outline" size="sm">
                  <Link href="/">
                    <PlusCircle className="h-4 w-4" aria-hidden="true" />
                    <span className="sr-only sm:not-sr-only">New Interview</span>
                  </Link>
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isLoggingOut}
                onClick={() => void logout()}
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Sign Out</span>
              </Button>
            </>
          ) : !isLoading ? (
            <>
              <Button asChild variant="ghost" size="sm">
                <Link href="/login">
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                  <span>Sign In</span>
                </Link>
              </Button>
              <Button asChild size="sm">
                <Link href="/register">Get Started</Link>
              </Button>
            </>
          ) : null}
        </nav>
      </div>
    </header>
  );
}
