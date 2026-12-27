"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading, redirectMode } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!isLoading && !isAuthenticated && redirectMode === "none") {
      const search = typeof window !== "undefined" ? window.location.search : "";
      const nextTarget = `${pathname || "/"}${search}`;
      router.replace(`/login?next=${encodeURIComponent(nextTarget)}`);
    }
  }, [isAuthenticated, isLoading, pathname, redirectMode, router]);

  if (isLoading || !isAuthenticated) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden="true" />
          <span>{isLoading ? "Checking session..." : "Redirecting to sign in..."}</span>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
