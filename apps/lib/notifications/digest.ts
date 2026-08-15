import { and, desc, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "../db";
import {
  categoryModerator,
  digestPreference,
  notification,
  notificationPreference,
  notificationTypeEnum,
  topic,
  unsubscribeToken,
  user,
  type Role
} from "../db/schema";
import { appUrl } from "../env";
import { sendLetter } from "../mail";
import { visibleCategoriesCondition, type Viewer } from "../permissions";
import type { CurrentUser } from "../auth/session";

/**
 * The digest is assembled in the worker, where there is neither a cookie nor a request
 * header — so the viewer has to be built by hand. Without that the letter would be composed as
 * a guest and stay silent about closed sections, or worse, tell everyone about them.
 */
async function viewerFor(userId: string): Promise<Viewer | null> {
  const [row] = await db.select().from(user).where(eq(user.id, userId)).limit(1);
  if (!row || row.deletedAt || row.banned) return null;

  const moderated =
    row.role === "member"
      ? await db
          .select({ categoryId: categoryModerator.categoryId })
          .from(categoryModerator)
          .where(eq(categoryModerator.userId, userId))
      : [];

  const person: CurrentUser = {
    id: row.id,
    name: row.name,
    username: row.username,
    email: row.email,
    image: row.image,
    role: row.role as Role,
    locale: row.locale,
    timezone: row.timezone,
    reputation: row.reputation,
    emailVerified: row.emailVerified,
    twoFactorEnabled: Boolean(row.twoFactorEnabled),
    banned: Boolean(row.banned),
    mutedUntil: row.mutedUntil,
    isTrusted: row.isTrusted
  };

  return {
    user: person,
    role: person.role,
    moderatedCategoryIds: moderated.map((item) => item.categoryId),
    // A digest is reading, and reading stays open whatever was decided about the membership.
    // Whether they may write does not come up here, so it is not asked.
    membership: null
  };
}

export type Digest = {
  missedNotifications: number;
  topics: { title: string; slug: string; postsCount: number; categoryName: string }[];
};

/**
 * What a person missed since the last letter: how often they were addressed and which
 * discussions ran livelier than the rest — but only in sections they may enter.
 */
export async function buildDigest(viewer: Viewer, since: Date): Promise<Digest> {
  if (!viewer.user) return { missedNotifications: 0, topics: [] };

  const [missed] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(notification)
    .where(
      and(
        eq(notification.userId, viewer.user.id),
        isNull(notification.readAt),
        isNull(notification.emailedAt),
        gt(notification.createdAt, since)
      )
    );

  const rows = await db
    .select({
      title: topic.title,
      slug: topic.slug,
      postsCount: topic.postsCount,
      categoryName: sql<string>`(select name from categories where categories.id = ${topic.categoryId})`
    })
    .from(topic)
    .where(
      and(
        eq(topic.state, "visible"),
        eq(topic.moderationState, "approved"),
        gt(topic.bumpedAt, since),
        sql`exists (
          select 1 from categories
          where categories.id = ${topic.categoryId} and (${visibleCategoriesCondition(viewer)})
        )`
      )
    )
    .orderBy(desc(topic.postsCount), desc(topic.bumpedAt))
    .limit(8);

  return { missedNotifications: missed?.count ?? 0, topics: rows };
}

async function unsubscribeTokenFor(userId: string): Promise<string> {
  const [existing] = await db
    .select({ token: unsubscribeToken.token })
    .from(unsubscribeToken)
    .where(eq(unsubscribeToken.userId, userId))
    .limit(1);

  if (existing) return existing.token;

  const token = crypto.randomUUID().replace(/-/g, "");
  await db.insert(unsubscribeToken).values({ token, userId }).onConflictDoNothing();
  return token;
}

/** Who is due: the digest is on and its period has passed since the last send. */
export async function usersDueForDigest(limit = 500): Promise<string[]> {
  const dailyCutoff = new Date(Date.now() - 20 * 3600_000);
  const weeklyCutoff = new Date(Date.now() - 6.5 * 86_400_000);

  const rows = await db
    .select({ userId: digestPreference.userId })
    .from(digestPreference)
    .innerJoin(user, eq(user.id, digestPreference.userId))
    .where(
      and(
        eq(digestPreference.enabled, true),
        eq(user.emailVerified, true),
        isNull(user.deletedAt),
        or(
          and(
            eq(digestPreference.frequency, "daily"),
            or(isNull(digestPreference.lastSentAt), lt(digestPreference.lastSentAt, dailyCutoff))
          ),
          and(
            eq(digestPreference.frequency, "weekly"),
            or(isNull(digestPreference.lastSentAt), lt(digestPreference.lastSentAt, weeklyCutoff))
          )
        )
      )
    )
    .limit(limit);

  return rows.map((row) => row.userId);
}

/**
 * One letter to one member. An empty digest is not sent: a letter saying "nothing happened
 * this week" is spam, not care.
 */
export async function sendDigestTo(userId: string): Promise<boolean> {
  const viewer = await viewerFor(userId);
  if (!viewer?.user) return false;

  const [preference] = await db
    .select()
    .from(digestPreference)
    .where(eq(digestPreference.userId, userId))
    .limit(1);

  if (!preference?.enabled) return false;

  const period = preference.frequency === "daily" ? 86_400_000 : 7 * 86_400_000;
  const since = preference.lastSentAt ?? new Date(Date.now() - period);

  const digest = await buildDigest(viewer, since);

  // The timestamp moves either way: otherwise an empty digest would be recomputed on every
  // pass until the end of time.
  await db
    .update(digestPreference)
    .set({ lastSentAt: new Date() })
    .where(eq(digestPreference.userId, userId));

  if (digest.missedNotifications === 0 && digest.topics.length === 0) return false;

  const site = appUrl();
  const token = await unsubscribeTokenFor(userId);

  const lines: string[] = [];

  if (digest.missedNotifications > 0) {
    lines.push(
      `You were mentioned and replied to: ${digest.missedNotifications} unread notifications.`
    );
  }

  if (digest.topics.length > 0) {
    lines.push("What was discussed most:");
    for (const item of digest.topics) {
      lines.push(`• ${item.title} (${item.categoryName}) — ${site}/t/${item.slug}`);
    }
  }

  await sendLetter({
    kind: "digest",
    to: viewer.user.email,
    subject:
      preference.frequency === "daily"
        ? "What happened on the forum today"
        : "What happened on the forum this week",
    body: lines.join("\n\n"),
    action: { label: "Open the forum", url: site },
    footnote: "This letter arrives on a schedule you can change in your settings.",
    unsubscribeToken: token
  });

  // Notifications that made it into the letter will not go into a digest a second time.
  await db
    .update(notification)
    .set({ emailedAt: new Date() })
    .where(
      and(
        eq(notification.userId, userId),
        isNull(notification.readAt),
        isNull(notification.emailedAt)
      )
    );

  return true;
}

/**
 * Unsubscribing by a token from a letter — it works without signing in to the forum.
 *
 * The link is in every letter, not only in the digest, so it turns mail off entirely: someone
 * who pressed "unsubscribe" under a reply notification does not expect a summary a week later.
 * Notifications inside the interface stay.
 */
export async function unsubscribeByToken(token: string): Promise<{ ok: boolean; email?: string }> {
  const [row] = await db
    .select({ userId: unsubscribeToken.userId, email: user.email })
    .from(unsubscribeToken)
    .innerJoin(user, eq(user.id, unsubscribeToken.userId))
    .where(eq(unsubscribeToken.token, token))
    .limit(1);

  if (!row) return { ok: false };

  await db
    .insert(digestPreference)
    .values({ userId: row.userId, enabled: false })
    .onConflictDoUpdate({
      target: digestPreference.userId,
      set: { enabled: false }
    });

  for (const type of notificationTypeEnum.enumValues) {
    await db
      .insert(notificationPreference)
      .values({ userId: row.userId, type, email: false })
      .onConflictDoUpdate({
        target: [notificationPreference.userId, notificationPreference.type],
        set: { email: false }
      });
  }

  return { ok: true, email: row.email };
}
