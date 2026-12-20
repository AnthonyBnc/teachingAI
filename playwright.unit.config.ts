import { defineConfig } from "@playwright/test";

// Unit tests: plain TypeScript modules (parser, narrator, API route with a mocked Gemini).
// No browser or server needed.
export default defineConfig({
  testDir: "tests/unit",
  timeout: 30_000,
  fullyParallel: true,
  reporter: process.env.CI ? "github" : "list",
});
