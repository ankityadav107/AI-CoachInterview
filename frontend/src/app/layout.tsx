import type { Metadata } from "next";
import localFont from "next/font/local";
import { AppHeader } from "@/components/layout/AppHeader";
import { GlobalErrorMonitor } from "@/components/telemetry/GlobalErrorMonitor";
import { AuthProvider } from "@/context/AuthContext";
import "./globals.css";

const geistSans = localFont({
  src: "./fonts/GeistVF.woff",
  variable: "--font-geist-sans",
  weight: "100 900",
});
const geistMono = localFont({
  src: "./fonts/GeistMonoVF.woff",
  variable: "--font-geist-mono",
  weight: "100 900",
});

export const metadata: Metadata = {
  title: "AI Interview Coach",
  description:
    "Practice realistic technical interviews with adaptive AI questioning and structured evaluation reports.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} min-h-screen bg-slate-50/70 font-sans text-foreground antialiased dark:bg-background`}
      >
        <AuthProvider>
          <div className="flex min-h-screen flex-col">
            <GlobalErrorMonitor />
            <AppHeader />
            <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
              {children}
            </main>
          </div>
        </AuthProvider>
      </body>
    </html>
  );
}
