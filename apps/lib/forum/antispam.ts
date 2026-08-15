import { and, eq, gt, sql } from "drizzle-orm";
import { db } from "../db";
import { actionRate } from "../db/schema";

/**
 * A sliding-window counter. It lives in Postgres rather than in process memory — otherwise
 * restarting the application zeroes every limit (see ADR 0001).
 */
export async function consumeRate(
  key: string,
  limit: number,
  windowSeconds: number
): Promise<boolean> {
  return (await bumpWindow(key, windowSeconds)) <= limit;
}

/**
 * The window the forum counts publishing attempts over. It belongs to the forum rather than to
 * any bot: one counter key, one window, however many bots ask about it — see ADR 0009.
 */
export const POST_RATE_WINDOW_SECONDS = 3600;

const postRateKey = (userId: string) => `post:${userId}`;

/**
 * Counts one publishing attempt and reports how many stand in the window.
 *
 * Advancing the counter is unconditional bookkeeping, done once per attempt before any bot
 * runs. No condition may do it: three bots asking about the rate would otherwise spend the
 * same window three times over, and the answer would depend on how many bots are installed.
 *
 * It counts attempts rather than published posts on purpose. Someone whose posts are refused
 * has still spent them, which is what stops a hunt for a wording that gets through.
 */
export async function recordPostAttempt(userId: string): Promise<number> {
  return bumpWindow(postRateKey(userId), POST_RATE_WINDOW_SECONDS);
}

/** Reads the same counter without touching it: an edit is a save, not a publication. */
export async function readPostAttempts(userId: string): Promise<number> {
  const [row] = await db
    .select({ count: actionRate.count })
    .from(actionRate)
    .where(
      and(
        eq(actionRate.key, postRateKey(userId)),
        gt(
          actionRate.windowStartedAt,
          new Date(Date.now() - POST_RATE_WINDOW_SECONDS * 1000)
        )
      )
    )
    .limit(1);

  return row?.count ?? 0;
}

async function bumpWindow(key: string, windowSeconds: number): Promise<number> {
  const [row] = await db
    .insert(actionRate)
    .values({ key, count: 1, windowStartedAt: new Date() })
    .onConflictDoUpdate({
      target: actionRate.key,
      set: {
        count: sql`case
          when ${actionRate.windowStartedAt} < now() - ${sql.raw(`interval '${windowSeconds} seconds'`)}
          then 1
          else ${actionRate.count} + 1
        end`,
        windowStartedAt: sql`case
          when ${actionRate.windowStartedAt} < now() - ${sql.raw(`interval '${windowSeconds} seconds'`)}
          then now()
          else ${actionRate.windowStartedAt}
        end`
      }
    })
    .returning({ count: actionRate.count });

  return row?.count ?? 1;
}
