import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { badge, user, userBadge } from "../db/schema";
import { notifyOne } from "../notifications/dispatch";
import type { Viewer } from "../permissions";
import type { WriteResult } from "../forum/write";
import { err } from "../errors";

/**
 * Badges are awarded by one rule of the form "a metric reached a threshold". The rule lives
 * in the badge's own row, so a new badge is created with data rather than with code — but the
 * list of metrics is closed: evaluating an arbitrary expression out of the database would mean
 * letting somebody else's code into the application.
 */
/**
 * What an automatic badge can count. Names only — the wording lives in the message
 * catalogue under `badges.metrics`, because this module is also used by the worker, which
 * has no locale to render in.
 */
export const METRICS = ["posts", "topics", "solutions", "reputation", "days"] as const;

export type Metric = (typeof METRICS)[number];

export function isMetric(value: string): value is Metric {
  return (METRICS as readonly string[]).includes(value);
}

type Snapshot = Record<Metric, number>;

async function snapshotFor(userId: string): Promise<Snapshot | null> {
  const [row] = await db
    .select({
      postsCount: user.postsCount,
      topicsCount: user.topicsCount,
      solutionsCount: user.solutionsCount,
      reputation: user.reputation,
      createdAt: user.createdAt,
      deletedAt: user.deletedAt
    })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);

  if (!row || row.deletedAt) return null;

  return {
    posts: row.postsCount,
    topics: row.topicsCount,
    solutions: row.solutionsCount,
    reputation: row.reputation,
    days: Math.floor((Date.now() - row.createdAt.getTime()) / 86_400_000)
  };
}

/**
 * Recomputing one member's badges. Idempotent: the primary key on the member-badge pair will
 * not let the same one be awarded twice, so the job can be queued after every single post.
 */
export async function evaluateBadges(userId: string): Promise<string[]> {
  const snapshot = await snapshotFor(userId);
  if (!snapshot) return [];

  const candidates = await db
    .select({
      id: badge.id,
      slug: badge.slug,
      name: badge.name,
      rule: badge.rule
    })
    .from(badge)
    .where(eq(badge.kind, "automatic"));

  if (candidates.length === 0) return [];

  const owned = await db
    .select({ badgeId: userBadge.badgeId })
    .from(userBadge)
    .where(eq(userBadge.userId, userId));

  const ownedIds = new Set(owned.map((row) => row.badgeId));

  const earned = candidates.filter((item) => {
    if (ownedIds.has(item.id)) return false;

    const rule = item.rule;
    if (!rule || !isMetric(rule.metric)) return false;

    return snapshot[rule.metric] >= rule.threshold;
  });

  if (earned.length === 0) return [];

  const awarded: string[] = [];

  for (const item of earned) {
    const inserted = await db
      .insert(userBadge)
      .values({ userId, badgeId: item.id })
      .onConflictDoNothing()
      .returning({ badgeId: userBadge.badgeId });

    // The notification and the counter move only on a real award: a concurrent recompute of
    // the same member must not congratulate them twice.
    if (inserted.length === 0) continue;

    await db
      .update(badge)
      .set({ awardedCount: sql`${badge.awardedCount} + 1` })
      .where(eq(badge.id, item.id));

    await notifyOne({
      userId,
      type: "badge",
      data: { badgeSlug: item.slug, badgeName: item.name }
    });

    awarded.push(item.slug);
  }

  return awarded;
}

export type BadgeSummary = {
  slug: string;
  name: string;
  description: string;
  icon: string | null;
  color: string | null;
  kind: "automatic" | "manual";
  rule: { metric: string; threshold: number } | null;
  awardedCount: number;
  /** Whether the viewer has it. */
  owned: boolean;
};

export async function listBadges(viewer: Viewer): Promise<BadgeSummary[]> {
  const rows = await db.select().from(badge).orderBy(desc(badge.awardedCount), badge.name);

  const owned = viewer.user
    ? await db
        .select({ badgeId: userBadge.badgeId })
        .from(userBadge)
        .where(eq(userBadge.userId, viewer.user.id))
    : [];

  const ownedIds = new Set(owned.map((row) => row.badgeId));

  return rows.map((row) => ({
    slug: row.slug,
    name: row.name,
    description: row.description,
    icon: row.icon,
    color: row.color,
    kind: row.kind,
    rule: row.rule,
    awardedCount: row.awardedCount,
    owned: ownedIds.has(row.id)
  }));
}

/** Who a particular badge was awarded to. */
export async function badgeHolders(slug: string, limit = 100) {
  return db
    .select({
      username: user.username,
      name: user.name,
      image: user.image,
      awardedAt: userBadge.awardedAt
    })
    .from(userBadge)
    .innerJoin(badge, eq(badge.id, userBadge.badgeId))
    .innerJoin(user, eq(user.id, userBadge.userId))
    .where(eq(badge.slug, slug))
    .orderBy(desc(userBadge.awardedAt))
    .limit(limit);
}

/**
 * Awarding by hand. It exists because not every merit is expressible as a metric — "helped
 * move the forum" cannot be written as a rule.
 */
export async function awardBadgeManually(
  viewer: Viewer,
  input: { username: string; badgeSlug: string }
): Promise<WriteResult<{ awarded: boolean }>> {
  const actor = viewer.user;
  if (!actor || viewer.role !== "admin") {
    return { ok: false, error: err("badgesAwardedByAdmin") };
  }

  const [target] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(sql`lower(${user.username})`, input.username.trim().replace(/^@/, "").toLowerCase()))
    .limit(1);

  if (!target) return { ok: false, error: err("memberNotFound") };

  const [item] = await db
    .select({ id: badge.id, name: badge.name, slug: badge.slug })
    .from(badge)
    .where(eq(badge.slug, input.badgeSlug))
    .limit(1);

  if (!item) return { ok: false, error: err("badgeNotFound") };

  const inserted = await db
    .insert(userBadge)
    .values({ userId: target.id, badgeId: item.id, awardedById: actor.id })
    .onConflictDoNothing()
    .returning({ badgeId: userBadge.badgeId });

  if (inserted.length === 0) {
    return { ok: false, error: err("badgeAlreadyHeld") };
  }

  await db
    .update(badge)
    .set({ awardedCount: sql`${badge.awardedCount} + 1` })
    .where(eq(badge.id, item.id));

  await notifyOne({
    userId: target.id,
    actorId: actor.id,
    type: "badge",
    data: { badgeSlug: item.slug, badgeName: item.name }
  });

  return { ok: true, value: { awarded: true } };
}

export async function revokeBadge(
  viewer: Viewer,
  input: { username: string; badgeSlug: string }
): Promise<WriteResult<null>> {
  if (!viewer.user || viewer.role !== "admin") {
    return { ok: false, error: err("badgesRemovedByAdmin") };
  }

  const [target] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(sql`lower(${user.username})`, input.username.trim().replace(/^@/, "").toLowerCase()))
    .limit(1);

  const [item] = await db
    .select({ id: badge.id })
    .from(badge)
    .where(eq(badge.slug, input.badgeSlug))
    .limit(1);

  if (!target || !item) return { ok: false, error: err("memberOrBadgeNotFound") };

  const removed = await db
    .delete(userBadge)
    .where(and(eq(userBadge.userId, target.id), eq(userBadge.badgeId, item.id)))
    .returning({ badgeId: userBadge.badgeId });

  if (removed.length > 0) {
    await db
      .update(badge)
      .set({ awardedCount: sql`greatest(0, ${badge.awardedCount} - 1)` })
      .where(eq(badge.id, item.id));
  }

  return { ok: true, value: null };
}

/**
 * Who to recompute on the daily pass. Only those whose metrics could have changed — once a
 * day that is cheap, but the list is bounded so the pass does not turn into a full scan of the
 * whole database.
 */
export async function usersDueForBadgeSweep(limit = 500): Promise<string[]> {
  const rows = await db
    .select({ id: user.id })
    .from(user)
    .where(
      and(
        sql`${user.deletedAt} is null`,
        // The "days on the forum" metric grows by itself, so the pass covers everyone who
        // has ever written anything.
        sql`${user.postsCount} > 0 or ${user.reputation} > 0`
      )
    )
    .orderBy(desc(user.lastSeenAt))
    .limit(limit);

  return rows.map((row) => row.id);
}

/** A member's badges — for their profile. */
export async function badgesOf(userIds: string[]) {
  if (userIds.length === 0) return new Map<string, { slug: string; name: string }[]>();

  const rows = await db
    .select({
      userId: userBadge.userId,
      slug: badge.slug,
      name: badge.name
    })
    .from(userBadge)
    .innerJoin(badge, eq(badge.id, userBadge.badgeId))
    .where(inArray(userBadge.userId, userIds));

  const map = new Map<string, { slug: string; name: string }[]>();
  for (const row of rows) {
    const list = map.get(row.userId) ?? [];
    list.push({ slug: row.slug, name: row.name });
    map.set(row.userId, list);
  }
  return map;
}
