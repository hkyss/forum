import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end scenarios run against an already running stack rather than a separately started
 * server: the point of these tests is to check exactly the build a person sees.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  expect: { timeout: 7_000 },
  fullyParallel: false,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://forum.localhost",
    // The forum picks a language from Accept-Language when a member has not chosen one, so
    // the browser's locale is what decides which catalogue these tests read.
    locale: "en-GB",
    trace: "retain-on-failure",
    screenshot: "only-on-failure"
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }]
});
