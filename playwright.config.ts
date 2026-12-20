import { defineConfig, devices } from "@playwright/test";

// End-to-end tests: build the app, start it on a spare port and drive it in Chromium.
// GEMINI_API_KEY is forced empty so the suite never calls (or bills) the real Gemini API;
// Gemini behaviour is tested against stubbed responses.
const PORT = Number(process.env.TEST_PORT ?? 3123);

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 120_000,
  expect: { timeout: 30_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : undefined,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1600, height: 960 },
    trace: "off",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1600, height: 960 } } }],
  webServer: {
    command: `npm run build && npm run start -- -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    timeout: 240_000,
    reuseExistingServer: !process.env.CI,
    env: { GEMINI_API_KEY: "", GEMINI_MODEL: "", GEMINI_FALLBACK_MODEL: "" },
  },
});
