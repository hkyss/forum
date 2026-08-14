import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "../env";
import * as schema from "./schema";

/**
 * Одно соединение на процесс. В dev-режиме Next.js перезагружает модули, поэтому
 * клиент прячется в globalThis — иначе каждая горячая перезагрузка оставляет
 * после себя ещё один пул и Postgres упирается в лимит соединений.
 */
const globalForDb = globalThis as unknown as {
  __forumSql?: ReturnType<typeof postgres>;
};

function client() {
  if (!globalForDb.__forumSql) {
    globalForDb.__forumSql = postgres(env().DATABASE_URL, {
      max: env().NODE_ENV === "production" ? 10 : 5,
      // Отключаем префетч: он ломает pgbouncer в transaction-режиме.
      prepare: false
    });
  }
  return globalForDb.__forumSql;
}

export const sql = client();

export const db = drizzle(sql, { schema });

export type Database = typeof db;

export { schema };
