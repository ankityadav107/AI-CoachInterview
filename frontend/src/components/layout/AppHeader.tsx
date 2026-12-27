"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BrainCircuit, PlusCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

export function AppHeader() {
  const pathname = usePathname();
  const isHome = pathname === "/";

  return (
    <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
        <Link
          href="/"
          className="flex items-center gap-2.5 rounded-md font-semibold tracking-tight text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
            <BrainCircuit className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="text-base sm:text-lg">AI Interview Coach</span>
        </Link>

        <nav aria-label="Primary navigation" className="flex items-center gap-3">
          {isHome ? (
            <Button asChild size="sm">
              <a href="#configure">Start Interview</a>
            </Button>
          ) : (
            <Button asChild variant="outline" size="sm">
              <Link href="/">
                <PlusCircle className="h-4 w-4" aria-hidden="true" />
                <span>New Interview</span>
              </Link>
            </Button>
          )}
        </nav>
      </div>
    </header>
  );
}
