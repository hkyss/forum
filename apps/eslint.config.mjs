import js from "@eslint/js";
import nextPlugin from "@next/eslint-plugin-next";
import tseslint from "typescript-eslint";

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    plugins: {
      "@next/next": nextPlugin
    },
    rules: {
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs["core-web-vitals"].rules
    }
  },
  {
    // Configs, the worker and the scripts run in Node, not in a browser.
    files: ["*.mjs", "*.ts", "worker/**/*.ts", "scripts/**/*.ts", "lib/**/*.ts"],
    languageOptions: {
      globals: {
        process: "readonly",
        console: "readonly",
        setInterval: "readonly",
        clearInterval: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly",
        crypto: "readonly",
        fetch: "readonly"
      }
    }
  },
  {
    // The service worker runs in neither the page nor Node: its global is `self`.
    files: ["public/sw.js"],
    languageOptions: {
      globals: {
        self: "readonly",
        clients: "readonly",
        caches: "readonly",
        URL: "readonly",
        fetch: "readonly"
      }
    }
  },
  {
    ignores: [
      ".next/**",
      ".next-build/**",
      "node_modules/**",
      "next-env.d.ts",
      "e2e/**",
      "playwright-report/**",
      "test-results/**",
      // Uploads and downloaded model weights. Nothing here is written by hand.
      "storage/**"
    ]
  }
);
