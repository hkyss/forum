import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "node",
    // Сценарии Playwright лежат рядом, но исполняются своим раннером —
    // vitest не должен их подхватывать по маске *.spec.ts.
    exclude: ["node_modules/**", ".next/**", "e2e/**"]
  }
});
