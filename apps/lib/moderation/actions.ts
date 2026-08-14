import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import {
  category,
  moderationAction,
  post,
  report,
  sanction,
  topic,
  user,
  type reportReasonEnum,
  type reportTargetEnum,
  type sanctionEnum
} from "../db/schema";
import { consumeRate } from "../forum/antispam";
import { notifyOne } from "../notifications/dispatch";
import { isModeratorOf, type Viewer } from "../permissions";
import { describeTarget } from "./target";
import type { WriteResult } from "../forum/write";

type SanctionKind = (typeof sanctionEnum.enumValues)[number];
type ReportTarget = (typeof reportTargetEnum.enumValues)[number];
type ReportReason = (typeof reportReasonEnum.enumValues)[number];

/**
 * Аудит-запись пишется в той же транзакции, что и само действие. Действие без
 * следа невозможно по построению — а не по договорённости соблюдать порядок.
 */
async function audit(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db,
  input: {
    actorId: string;
    action: string;
    targetType: string;
    targetId: string;
    reason?: string | null;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  await tx.insert(moderationAction).values({
    actorId: input.actorId,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId,
    reason: input.reason ?? null,
    metadata: input.metadata ?? null
  });
}

async function requireModeratorOfTopic(
  viewer: Viewer,
  topicId: string
): Promise<{ categoryId: string; authorId: string | null; slug: string } | null> {
  const [row] = await db
    .select({ categoryId: topic.categoryId, authorId: topic.authorId, slug: topic.slug })
    .from(topic)
    .where(eq(topic.id, topicId))
    .limit(1);

  if (!row) return null;
  return isModeratorOf(viewer, row.categoryId) ? row : null;
}

export async function setTopicFlags(
  viewer: Viewer,
  input: { topicId: string; isPinned?: boolean; isLocked?: boolean; reason?: string }
): Promise<WriteResult<{ slug: string }>> {
  const actor = viewer.user;
  if (!actor) return { ok: false, error: "Требуется вход" };

  const target = await requireModeratorOfTopic(viewer, input.topicId);
  if (!target) return { ok: false, error: "Нет прав на модерацию этой темы" };

  await db.transaction(async (tx) => {
    await tx
      .update(topic)
      .set({
        ...(input.isPinned === undefined ? {} : { isPinned: input.isPinned }),
        ...(input.isLocked === undefined ? {} : { isLocked: input.isLocked }),
        updatedAt: new Date()
      })
      .where(eq(topic.id, input.topicId));

    await audit(tx, {
      actorId: actor.id,
      action: input.isLocked === undefined ? "topic.pin" : "topic.lock",
      targetType: "topic",
      targetId: input.topicId,
      reason: input.reason,
      metadata: { isPinned: input.isPinned, isLocked: input.isLocked }
    });
  });

  return { ok: true, value: { slug: target.slug } };
}

export async function moveTopic(
  viewer: Viewer,
  input: { topicId: string; categorySlug: string; reason?: string }
): Promise<WriteResult<{ slug: string }>> {
  const actor = viewer.user;
  if (!actor) return { ok: false, error: "Требуется вход" };

  const target = await requireModeratorOfTopic(viewer, input.topicId);
  if (!target) return { ok: false, error: "Нет прав на модерацию этой темы" };

  const [destination] = await db
    .select({ id: category.id })
    .from(category)
    .where(eq(category.slug, input.categorySlug))
    .limit(1);

  if (!destination) return { ok: false, error: "Категория не найдена" };
  if (!isModeratorOf(viewer, destination.id)) {
    return { ok: false, error: "Нет прав на модерацию категории назначения" };
  }

  await db.transaction(async (tx) => {
    await tx
      .update(topic)
      .set({ categoryId: destination.id, updatedAt: new Date() })
      .where(eq(topic.id, input.topicId));

    // Счётчики двух категорий разъезжаются при переносе, поэтому правятся сразу.
    await tx
      .update(category)
      .set({ topicsCount: sql`greatest(0, ${category.topicsCount} - 1)` })
      .where(eq(category.id, target.categoryId));

    await tx
      .update(category)
      .set({ topicsCount: sql`${category.topicsCount} + 1` })
      .where(eq(category.id, destination.id));

    await audit(tx, {
      actorId: actor.id,
      action: "topic.move",
      targetType: "topic",
      targetId: input.topicId,
      reason: input.reason,
      metadata: { from: target.categoryId, to: destination.id }
    });
  });

  if (target.authorId) {
    await notifyOne({
      userId: target.authorId,
      actorId: actor.id,
      type: "moderation",
      topicId: input.topicId,
      data: { action: "topic.move", topicSlug: target.slug, reason: input.reason ?? null }
    });
  }

  return { ok: true, value: { slug: target.slug } };
}

export async function setPostVisibility(
  viewer: Viewer,
  input: { postId: string; state: "visible" | "hidden"; reason?: string }
): Promise<WriteResult<{ topicSlug: string }>> {
  const actor = viewer.user;
  if (!actor) return { ok: false, error: "Требуется вход" };

  const [row] = await db
    .select({ id: post.id, topicId: topic.id, slug: topic.slug, categoryId: topic.categoryId })
    .from(post)
    .innerJoin(topic, eq(topic.id, post.topicId))
    .where(eq(post.id, input.postId))
    .limit(1);

  if (!row) return { ok: false, error: "Сообщение не найдено" };
  if (!isModeratorOf(viewer, row.categoryId)) {
    return { ok: false, error: "Нет прав на модерацию" };
  }

  await db.transaction(async (tx) => {
    await tx.update(post).set({ state: input.state }).where(eq(post.id, input.postId));
    await audit(tx, {
      actorId: actor.id,
      action: input.state === "hidden" ? "post.hide" : "post.show",
      targetType: "post",
      targetId: input.postId,
      reason: input.reason
    });
  });

  return { ok: true, value: { topicSlug: row.slug } };
}

/** Одобрение поста с премодерации: он становится виден и двигает тему в ленте. */
export async function approvePost(
  viewer: Viewer,
  input: { postId: string }
): Promise<WriteResult<{ topicSlug: string }>> {
  const actor = viewer.user;
  if (!actor) return { ok: false, error: "Требуется вход" };

  const [row] = await db
    .select({
      id: post.id,
      authorId: post.authorId,
      topicId: topic.id,
      slug: topic.slug,
      categoryId: topic.categoryId,
      position: post.position
    })
    .from(post)
    .innerJoin(topic, eq(topic.id, post.topicId))
    .where(and(eq(post.id, input.postId), eq(post.moderationState, "pending")))
    .limit(1);

  if (!row) return { ok: false, error: "Сообщение не найдено или уже разобрано" };
  if (!isModeratorOf(viewer, row.categoryId)) {
    return { ok: false, error: "Нет прав на модерацию" };
  }

  const now = new Date();

  await db.transaction(async (tx) => {
    await tx.update(post).set({ moderationState: "approved" }).where(eq(post.id, input.postId));

    await tx
      .update(topic)
      .set({ lastPostAt: now, lastPostId: row.id, bumpedAt: now })
      .where(eq(topic.id, row.topicId));

    if (row.authorId) {
      await tx
        .update(user)
        .set({ postsCount: sql`${user.postsCount} + 1`, isTrusted: true })
        .where(eq(user.id, row.authorId));
    }

    await audit(tx, {
      actorId: actor.id,
      action: "post.approve",
      targetType: "post",
      targetId: input.postId
    });
  });

  return { ok: true, value: { topicSlug: row.slug } };
}

/**
 * Санкция участнику. Предупреждение только фиксируется, мут закрывает запись до
 * срока, бан закрывает доступ — последнее ведёт Better Auth через свои колонки.
 */
export async function applySanction(
  viewer: Viewer,
  input: { userId: string; kind: SanctionKind; reason: string; expiresAt?: Date | null }
): Promise<WriteResult<{ userId: string }>> {
  const actor = viewer.user;
  if (!actor) return { ok: false, error: "Требуется вход" };
  if (viewer.role !== "moderator" && viewer.role !== "admin") {
    return { ok: false, error: "Санкции накладывают модераторы" };
  }

  const [target] = await db
    .select({ id: user.id, role: user.role })
    .from(user)
    .where(eq(user.id, input.userId))
    .limit(1);

  if (!target) return { ok: false, error: "Участник не найден" };
  if (target.role === "admin") {
    return { ok: false, error: "На админа санкцию наложить нельзя" };
  }
  if (target.id === actor.id) {
    return { ok: false, error: "Санкция самому себе не имеет смысла" };
  }

  await db.transaction(async (tx) => {
    await tx.insert(sanction).values({
      userId: input.userId,
      kind: input.kind,
      reason: input.reason,
      issuedById: actor.id,
      expiresAt: input.expiresAt ?? null
    });

    if (input.kind === "mute") {
      await tx
        .update(user)
        .set({ mutedUntil: input.expiresAt ?? new Date(Date.now() + 24 * 3600_000) })
        .where(eq(user.id, input.userId));
    }

    if (input.kind === "ban") {
      await tx
        .update(user)
        .set({
          banned: true,
          banReason: input.reason,
          banExpires: input.expiresAt ?? null
        })
        .where(eq(user.id, input.userId));
    }

    await audit(tx, {
      actorId: actor.id,
      action: `user.${input.kind}`,
      targetType: "user",
      targetId: input.userId,
      reason: input.reason,
      metadata: { expiresAt: input.expiresAt?.toISOString() ?? null }
    });
  });

  await notifyOne({
    userId: input.userId,
    actorId: actor.id,
    type: "moderation",
    data: { action: input.kind, reason: input.reason }
  });

  return { ok: true, value: { userId: input.userId } };
}

export async function fileReport(
  viewer: Viewer,
  input: {
    targetType: ReportTarget;
    targetId: string;
    reason: ReportReason;
    details?: string;
  }
): Promise<WriteResult<{ id: string }>> {
  const me = viewer.user;
  if (!me) return { ok: false, error: "Требуется вход" };

  // Жаловаться можно только на то, что видно самому жалобщику: иначе формой
  // можно проверять, существует ли сообщение в закрытом разделе.
  const target = await describeTarget(viewer, input.targetType, input.targetId);
  if (!target) return { ok: false, error: "Не удалось найти то, на что вы жалуетесь" };

  if (input.targetType === "user" && input.targetId === me.id) {
    return { ok: false, error: "На себя жаловаться незачем" };
  }

  // Одна открытая жалоба на объект от одного участника: повторные только
  // раздувают очередь, ничего не добавляя модератору.
  const [duplicate] = await db
    .select({ id: report.id })
    .from(report)
    .where(
      and(
        eq(report.reporterId, me.id),
        eq(report.targetType, input.targetType),
        eq(report.targetId, input.targetId),
        eq(report.state, "open")
      )
    )
    .limit(1);

  if (duplicate) {
    return { ok: false, error: "Вы уже пожаловались на это — модераторы разбираются" };
  }

  const withinRate = await consumeRate(`report:${me.id}`, 10, 3600);
  if (!withinRate) {
    return { ok: false, error: "Слишком много жалоб за час. Подождите." };
  }

  const [row] = await db
    .insert(report)
    .values({
      reporterId: me.id,
      targetType: input.targetType,
      targetId: input.targetId,
      reason: input.reason,
      details: input.details ?? null
    })
    .returning({ id: report.id });

  return { ok: true, value: { id: row.id } };
}

export async function resolveReport(
  viewer: Viewer,
  input: { reportId: string; state: "resolved" | "rejected"; note?: string }
): Promise<WriteResult<{ id: string }>> {
  const actor = viewer.user;
  if (!actor) return { ok: false, error: "Требуется вход" };
  if (viewer.role !== "moderator" && viewer.role !== "admin") {
    return { ok: false, error: "Жалобы разбирают модераторы" };
  }

  const [row] = await db
    .update(report)
    .set({
      state: input.state,
      resolvedById: actor.id,
      resolvedAt: new Date(),
      resolutionNote: input.note ?? null
    })
    .where(eq(report.id, input.reportId))
    .returning({ id: report.id, reporterId: report.reporterId });

  if (!row) return { ok: false, error: "Жалоба не найдена" };

  await audit(db, {
    actorId: actor.id,
    action: `report.${input.state}`,
    targetType: "report",
    targetId: input.reportId,
    reason: input.note
  });

  if (row.reporterId) {
    await notifyOne({
      userId: row.reporterId,
      actorId: actor.id,
      type: "report_resolved",
      data: { state: input.state, note: input.note ?? null }
    });
  }

  return { ok: true, value: { id: row.id } };
}

/** Очередь разбора: открытые жалобы и всё, что ждёт премодерации. */
export async function moderationQueue(viewer: Viewer) {
  if (viewer.role !== "moderator" && viewer.role !== "admin") {
    return { reports: [], pending: [], recent: [] };
  }

  const reports = await db
    .select({
      id: report.id,
      targetType: report.targetType,
      targetId: report.targetId,
      reason: report.reason,
      details: report.details,
      createdAt: report.createdAt,
      reporterName: user.name,
      reporterUsername: user.username
    })
    .from(report)
    .leftJoin(user, eq(user.id, report.reporterId))
    .where(eq(report.state, "open"))
    .orderBy(desc(report.createdAt))
    .limit(50);

  const pending = await db
    .select({
      id: post.id,
      body: sql<string>`left(${post.bodyMarkdown}, 300)`,
      createdAt: post.createdAt,
      topicTitle: topic.title,
      topicSlug: topic.slug,
      position: post.position,
      authorName: user.name,
      authorUsername: user.username
    })
    .from(post)
    .innerJoin(topic, eq(topic.id, post.topicId))
    .leftJoin(user, eq(user.id, post.authorId))
    .where(eq(post.moderationState, "pending"))
    .orderBy(desc(post.createdAt))
    .limit(50);

  const recent = await db
    .select({
      id: moderationAction.id,
      action: moderationAction.action,
      targetType: moderationAction.targetType,
      targetId: moderationAction.targetId,
      reason: moderationAction.reason,
      createdAt: moderationAction.createdAt,
      actorName: user.name,
      actorUsername: user.username
    })
    .from(moderationAction)
    .leftJoin(user, eq(user.id, moderationAction.actorId))
    .orderBy(desc(moderationAction.createdAt))
    .limit(30);

  return { reports, pending, recent };
}
