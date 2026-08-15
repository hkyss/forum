import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "../env";
import * as schema from "./schema";

/**
 * One connection per process. In dev mode Next.js reloads modules, so the client hides in
 * globalThis — otherwise every hot reload leaves another pool behind and Postgres runs into its
 * connection limit.
 */
const globalForDb = globalThis as unknown as {
  __forumSql?: ReturnType<typeof postgres>;
};

function client() {
  if (!globalForDb.__forumSql) {
    globalForDb.__forumSql = postgres(env().DATABASE_URL, {
      max: env().NODE_ENV === "production" ? 10 : 5,
      // Prefetch is off: it breaks pgbouncer in transaction mode.
      prepare: false
    });
  }
  return globalForDb.__forumSql;
}

export const sql = client();

export const db = drizzle(sql, { schema });

export type Database = typeof db;

export { schema };
