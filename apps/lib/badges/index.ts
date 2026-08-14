import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { badge, user, userBadge } from "../db/schema";
import { notifyOne } from "../notifications/dispatch";
import type { Viewer } from "../permissions";
import type { WriteResult } from "../forum/write";

/**
 * Бейджи выдаются по одному правилу вида «метрика достигла порога». Правило
 * лежит в самой строке бейджа, поэтому новый бейдж заводится данными, а не
 * кодом — но список метрик закрыт: считать произвольное выражение из БД значит
 * пустить в приложение чужой код.
 */
export const METRICS = {
  posts: "Опубликованных сообщений",
  topics: "Созданных тем",
  solutions: "Ответов, отмеченных решением",
  reputation: "Репутация",
  days: "Дней на форуме"
} as const;

export type Metric = keyof typeof METRICS;

export function isMetric(value: string): value is Metric {
  return value in METRICS;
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
 * Пересчёт бейджей одного участника. Идемпотентен: первичный ключ по паре
 * участник-бейдж не даст выдать одно и то же дважды, поэтому задачу можно
 * ставить хоть после каждого сообщения.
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

    // Уведомление и счётчик двигаются только при настоящей выдаче: параллельный
    // пересчёт того же участника не должен поздравлять его дважды.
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
  /** Есть ли он у смотрящего. */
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

/** Кому выдан конкретный бейдж. */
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
 * Ручная выдача. Существует потому, что не всякая заслуга выражается метрикой —
 * «помог с переездом форума» правилом не опишешь.
 */
export async function awardBadgeManually(
  viewer: Viewer,
  input: { username: string; badgeSlug: string }
): Promise<WriteResult<{ awarded: boolean }>> {
  const actor = viewer.user;
  if (!actor || viewer.role !== "admin") {
    return { ok: false, error: "Бейджи вручную выдаёт администратор" };
  }

  const [target] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(sql`lower(${user.username})`, input.username.trim().replace(/^@/, "").toLowerCase()))
    .limit(1);

  if (!target) return { ok: false, error: "Участник не найден" };

  const [item] = await db
    .select({ id: badge.id, name: badge.name, slug: badge.slug })
    .from(badge)
    .where(eq(badge.slug, input.badgeSlug))
    .limit(1);

  if (!item) return { ok: false, error: "Бейдж не найден" };

  const inserted = await db
    .insert(userBadge)
    .values({ userId: target.id, badgeId: item.id, awardedById: actor.id })
    .onConflictDoNothing()
    .returning({ badgeId: userBadge.badgeId });

  if (inserted.length === 0) {
    return { ok: false, error: "У участника уже есть этот бейдж" };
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
    return { ok: false, error: "Бейджи снимает администратор" };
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

  if (!target || !item) return { ok: false, error: "Участник или бейдж не найден" };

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
 * Кого пересчитать в ежедневном обходе. Только тех, у кого метрики могли
 * измениться, плюс всех — раз в сутки это дёшево, но список ограничен, чтобы
 * обход не превратился в полный проход по всей базе.
 */
export async function usersDueForBadgeSweep(limit = 500): Promise<string[]> {
  const rows = await db
    .select({ id: user.id })
    .from(user)
    .where(
      and(
        sql`${user.deletedAt} is null`,
        // Метрика «дней на форуме» растёт сама, поэтому в обход попадают все,
        // кто хоть раз что-то написал.
        sql`${user.postsCount} > 0 or ${user.reputation} > 0`
      )
    )
    .orderBy(desc(user.lastSeenAt))
    .limit(limit);

  return rows.map((row) => row.id);
}

/** Бейджи участника — для профиля. */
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
