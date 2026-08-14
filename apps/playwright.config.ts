import { defineConfig, devices } from "@playwright/test";

/**
 * Сквозные сценарии гоняются против уже поднятого стека, а не против отдельно
 * запущенного сервера: смысл этих тестов в том, чтобы проверить ровно ту
 * сборку, которую видит человек.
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
    locale: "ru-RU",
    trace: "retain-on-failure",
    screenshot: "only-on-failure"
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }]
});
