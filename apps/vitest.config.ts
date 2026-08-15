import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "node",
    /*
     * One file at a time. The integration tests share a single Postgres, and several of them
     * assert on something global — what the top of a digest holds, what a feed ranks first.
     * Run concurrently, those assertions depend on whichever fixtures another file happens to
     * have alive at that moment, which is a failure that arrives months later and looks random.
     */
    fileParallelism: false,
    // The Playwright scenarios live alongside but run under their own runner — vitest must not
    // pick them up through the *.spec.ts glob.
    exclude: ["node_modules/**", ".next/**", "e2e/**"]
  }
});
