import { sql } from "drizzle-orm";
import { db } from "../db";
import { actionRate, bannedWord } from "../db/schema";
import { getSettings } from "../settings";
import type { Viewer } from "../permissions";
import { err, type ForumError } from "../errors";

export type SpamVerdict =
  { allowed: true; needsReview: boolean } | { allowed: false; reason: ForumError };

/**
 * A sliding-window counter. It lives in Postgres rather than in process memory — otherwise
 * restarting the application zeroes every limit (see ADR 0001).
 */
export async function consumeRate(
  key: string,
  limit: number,
  windowSeconds: number
): Promise<boolean> {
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

  return (row?.count ?? 1) <= limit;
}

const LINK_PATTERN = /https?:\/\/|www\./i;

/**
 * The single check on text being published. It answers not "spam or not" but what to do with
 * it: let it through, send it for review, or refuse it.
 */
export async function screenContent(viewer: Viewer, body: string): Promise<SpamVerdict> {
  const settings = await getSettings();
  const user = viewer.user;

  if (!user) return { allowed: false, reason: err("signInRequired") };

  if (body.trim().length < settings.minPostLength) {
    return { allowed: false, reason: err("postTooShort") };
  }

  if (body.length > settings.maxPostLength) {
    return { allowed: false, reason: err("postTooLong") };
  }

  const withinRate = await consumeRate(`post:${user.id}`, settings.postsPerHour, 3600);
  if (!withinRate) {
    return { allowed: false, reason: err("tooManyPosts") };
  }

  const trusted = user.isTrusted || viewer.role === "moderator" || viewer.role === "admin";

  if (!trusted && settings.blockLinksForNewMembers && LINK_PATTERN.test(body)) {
    return {
      allowed: false,
      reason: err("noLinksForNewMembers")
    };
  }

  const words = await db.select().from(bannedWord);
  for (const word of words) {
    const hit = word.isRegex
      ? safeRegexTest(word.pattern, body)
      : body.toLowerCase().includes(word.pattern.toLowerCase());

    if (!hit) continue;
    if (word.action === "block") {
      return { allowed: false, reason: err("forbiddenWords") };
    }
    return { allowed: true, needsReview: true };
  }

  const needsReview = !trusted && settings.premoderateFirstPost;
  return { allowed: true, needsReview };
}

/** The pattern comes from an admin, so a malformed one must not bring the forum down. */
function safeRegexTest(pattern: string, value: string): boolean {
  try {
    return new RegExp(pattern, "iu").test(value);
  } catch {
    return false;
  }
}
