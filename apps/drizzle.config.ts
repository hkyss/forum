import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./lib/db/schema/index.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "postgresql://forum:forum@postgres:5432/forum"
  },
  casing: "snake_case",
  verbose: true,
  strict: true
});
