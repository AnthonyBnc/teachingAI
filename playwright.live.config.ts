import { defineConfig } from "@playwright/test";

// Live tests: call the real Gemini API through the /api/ai route. Skipped without GEMINI_API_KEY.
// Run on demand only (npm run test:live, or the manual "Live Gemini test" workflow).
export default defineConfig({
  testDir: "tests/live",
  timeout: 120_000,
  workers: 1,
  retries: 1,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
});
