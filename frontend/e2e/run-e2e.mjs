import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { chromium } from "playwright";

const FRONTEND_DIR = path.resolve(import.meta.dirname, "..");
const ROOT_DIR = path.resolve(FRONTEND_DIR, "..");
const BACKEND_DIR = path.join(ROOT_DIR, "backend");
const PYTHON_EXE = path.join(BACKEND_DIR, ".venv", "Scripts", "python.exe");

const BACKEND_PORT = 8011;
const FRONTEND_PORT = 3011;
const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`;
const FRONTEND_URL = `http://127.0.0.1:${FRONTEND_PORT}`;

function resolveBrowserExecutable() {
  const candidates = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error("Neither Chrome nor Edge executable was found for Playwright E2E.");
}

async function waitForHttpOk(url, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (res.ok) return;
      lastError = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastError = err;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timed out waiting for ${url}: ${lastError?.message || "unknown error"}`);
}

function killProcessTree(child) {
  if (!child) return;
  try {
    child.stdout?.destroy();
    child.stderr?.destroy();
  } catch {
    // Ignore stream close errors
  }
  if (!child.pid) return;
  try {
    execSync(`taskkill /PID ${child.pid} /T /F`, { stdio: "ignore", timeout: 5000 });
  } catch {
    try {
      child.kill("SIGKILL");
    } catch {
      // Ignore already exited
    }
  }
}

async function runE2E() {
  const browserPath = resolveBrowserExecutable();
  const logs = [];

  const backendProc = spawn(
    PYTHON_EXE,
    ["-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", String(BACKEND_PORT)],
    {
      cwd: BACKEND_DIR,
      env: {
        ...process.env,
        CORS_ORIGINS: `${FRONTEND_URL},http://localhost:${FRONTEND_PORT}`,
      },
      stdio: ["ignore", "pipe", "pipe"],
    }
  );
  backendProc.stdout.on("data", (d) => logs.push(`[backend] ${d.toString().trim()}`));
  backendProc.stderr.on("data", (d) => logs.push(`[backend] ${d.toString().trim()}`));

  // Use next dev directly via Node so NEXT_PUBLIC_API_BASE_URL from env overrides .env.local cleanly
  const nextBin = path.join(FRONTEND_DIR, "node_modules", "next", "dist", "bin", "next");
  const frontendProc = spawn(
    process.execPath,
    [nextBin, "dev", "-H", "127.0.0.1", "-p", String(FRONTEND_PORT)],
    {
      cwd: FRONTEND_DIR,
      env: {
        ...process.env,
        NEXT_PUBLIC_API_BASE_URL: BACKEND_URL,
      },
      stdio: ["ignore", "pipe", "pipe"],
    }
  );
  frontendProc.stdout.on("data", (d) => logs.push(`[frontend] ${d.toString().trim()}`));
  frontendProc.stderr.on("data", (d) => logs.push(`[frontend] ${d.toString().trim()}`));

  let browser;
  try {
    console.log("Waiting for FastAPI backend and Next.js frontend...");
    await waitForHttpOk(`${BACKEND_URL}/health`, 30000);
    console.log("Backend ready. Waiting for Next.js frontend...");
    await waitForHttpOk(`${FRONTEND_URL}/`, 90000);
    console.log("Frontend ready. Launching Chromium...");

    browser = await chromium.launch({
      executablePath: browserPath,
      headless: true,
    });

    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const page = await context.newPage();

    const consoleErrors = [];
    const pageErrors = [];
    const serverErrors = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });
    page.on("response", (res) => {
      if (res.status() >= 500) {
        serverErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    // 1. Landing page render + mobile layout overflow check + unauthenticated setup gate
    await page.goto(FRONTEND_URL, { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: /sharpen your technical interviews/i }).waitFor();
    await page.getByText(/sign in to launch and isolate your personal interview session/i).waitFor();

    await page.setViewportSize({ width: 375, height: 812 });
    const hasMobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    if (hasMobileOverflow) {
      throw new Error("Detected horizontal overflow on 375px mobile viewport.");
    }
    await page.setViewportSize({ width: 1280, height: 800 });

    // 1b. Protected route redirects unauthenticated users to /login
    await page.goto(`${FRONTEND_URL}/interview/00000000-0000-4000-8000-000000000000`, {
      waitUntil: "networkidle",
    });
    await page.waitForURL(/\/login\?next=/);

    // 1c. Navigate to /register, create a new account, and land on /
    await page.goto(`${FRONTEND_URL}/register`, { waitUntil: "networkidle" });
    const testEmail = `e2e-${Date.now()}@example.com`;
    await page.getByLabel(/full name/i).fill("E2E Candidate");
    await page.getByLabel(/email/i).fill(testEmail);
    await page.getByLabel(/password/i).fill("E2ePassword1");
    await page.getByRole("button", { name: /create account/i }).click();
    await page.waitForURL(`${FRONTEND_URL}/`);
    await page.getByText("E2E Candidate").waitFor();

    // 2. Client-side custom topic validation check
    await page.locator("#topic-select").click();
    await page.getByRole("option", { name: "Custom topic" }).click();
    await page.locator("#custom-topic-input").fill("X");
    await page.getByRole("button", { name: /begin interview/i }).click();
    await page.getByText(/custom topic must be at least 2 characters long/i).waitFor();

    // 3. Pick React pill, Medium difficulty, and start live interview
    await page.getByRole("button", { name: "React", exact: true }).click();
    await page.getByRole("radio", { name: /medium/i }).click();
    await page.getByRole("button", { name: /begin interview/i }).click();

    await page.waitForURL(/\/interview\/[0-9a-f-]+$/i, { timeout: 45000 });
    await page.getByText("AI Interviewer").first().waitFor({ timeout: 30000 });

    // 4. Submit candidate answer and verify AI follow-up
    const answerBox = page.getByLabel(/your answer/i);
    await answerBox.fill(
      "React reconciliation compares the previous and next virtual DOM element trees. Elements with matching types update in place, while stable unique keys let React track reordered list items accurately."
    );
    await page.getByRole("button", { name: /submit answer/i }).click();
    await page.getByText("Question 2 of 8").waitFor({ timeout: 45000 });

    // 5. End Interview dialog Escape cancel, then confirm
    await page.getByRole("button", { name: /end interview/i }).click();
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "detached" });

    await page.getByRole("button", { name: /end interview/i }).click();
    await page.getByRole("button", { name: /end & finish/i }).click();
    await page.getByText("Interview Complete").waitFor({ timeout: 15000 });

    // 6. Navigate to performance report and verify all sections render
    await page.getByRole("button", { name: /view performance report/i }).click();
    await page.waitForURL(/\/report\/[0-9a-f-]+$/i, { timeout: 45000 });
    await page.getByText("Performance Report", { exact: true }).waitFor({ timeout: 45000 });
    await page.getByText("Overall Verdict", { exact: true }).waitFor();
    await page.getByText("Strengths", { exact: true }).waitFor();
    await page.getByText("Weaknesses & Gaps", { exact: true }).waitFor();
    await page.getByText("Recommended Revision Areas", { exact: true }).waitFor();

    // Toggle transcript review
    await page.getByRole("button", { name: /review transcript/i }).click();
    await page.getByText("Interview Transcript", { exact: true }).waitFor();

    // 7. Return home and test Sign Out + Sign In
    await page.getByRole("link", { name: /start another interview/i }).click();
    await page.waitForURL(`${FRONTEND_URL}/`);

    await page.getByRole("button", { name: /sign out/i }).click();
    await page.waitForURL(`${FRONTEND_URL}/login`);
    await page.getByLabel(/email/i).fill(testEmail);
    await page.getByLabel(/password/i).fill("E2ePassword1");
    await page.getByRole("button", { name: /sign in/i }).click();
    await page.waitForURL(`${FRONTEND_URL}/`);
    await page.getByText("E2E Candidate").waitFor();

    if (consoleErrors.length || pageErrors.length || serverErrors.length) {
      throw new Error(
        `Runtime errors detected:\nConsole: ${JSON.stringify(consoleErrors)}\nPage: ${JSON.stringify(pageErrors)}\nServer: ${JSON.stringify(serverErrors)}`
      );
    }

    console.log("E2E_PASSED: Full user journey completed cleanly with zero console, page, or 5xx errors.");
  } catch (error) {
    console.error("E2E_FAILED:", error);
    console.error("Recent server logs:\n" + logs.slice(-25).join("\n"));
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    killProcessTree(frontendProc);
    killProcessTree(backendProc);
  }
  process.exit(process.exitCode ?? 0);
}

await runE2E();
