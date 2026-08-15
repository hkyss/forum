import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import {
  bookmark,
  category,
  post,
  reaction,
  reputationEvent,
  subscription,
  topic,
  user,
  type reactionEnum,
  type subscriptionTargetEnum
} from "../db/schema";
import { notifyOne } from "../notifications/dispatch";
import { enqueue, QUEUE } from "../queue";
import { canMarkSolution, canWriteAtAll, type Viewer } from "../permissions";
import { getSettings } from "../settings";
import type { WriteResult } from "./write";
import { err } from "../errors";

type ReactionKind = (typeof reactionEnum.enumValues)[number];
type SubscriptionTarget = (typeof subscriptionTargetEnum.enumValues)[number];

/**
 * A reaction toggles: pressing again removes it. The counter on the post is a cache, so it
 * moves in the same transaction as the reaction row itself.
 */
export async function toggleReaction(
  viewer: Viewer,
  input: { postId: string; kind: ReactionKind }
): Promise<WriteResult<{ active: boolean; count: number }>> {
  if (!canWriteAtAll(viewer) || !viewer.user) {
    return { ok: false, error: err("reactionsNeedVerifiedEmail") };
  }

  const me = viewer.user;

  const [target] = await db
    .select({ id: post.id, authorId: post.authorId, topicId: post.topicId })
    .from(post)
    .where(and(eq(post.id, input.postId), eq(post.state, "visible")))
    .limit(1);

  if (!target) return { ok: false, error: err("postNotFound") };

  const result = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: reaction.id })
      .from(reaction)
      .where(
        and(
          eq(reaction.postId, input.postId),
          eq(reaction.userId, me.id),
          eq(reaction.kind, input.kind)
        )
      )
      .limit(1);

    if (existing) {
      await tx.delete(reaction).where(eq(reaction.id, existing.id));
      await tx
        .update(post)
        .set({ reactionsCount: sql`greatest(0, ${post.reactionsCount} - 1)` })
        .where(eq(post.id, input.postId));
      return { active: false };
    }

    await tx.insert(reaction).values({ postId: input.postId, userId: me.id, kind: input.kind });
    await tx
      .update(post)
      .set({ reactionsCount: sql`${post.reactionsCount} + 1` })
      .where(eq(post.id, input.postId));
    return { active: true };
  });

  const [counts] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(reaction)
    .where(eq(reaction.postId, input.postId));

  if (result.active && target.authorId && target.authorId !== me.id) {
    const settings = await getSettings();
    await grantReputation(
      target.authorId,
      "post.reaction",
      input.postId,
      settings.reputationPerReaction
    );
    await notifyOne({
      userId: target.authorId,
      actorId: me.id,
      type: "reaction",
      topicId: target.topicId,
      postId: target.id,
      data: { kind: input.kind, actorName: me.name, actorUsername: me.username }
    });
  }

  return { ok: true, value: { active: result.active, count: counts?.count ?? 0 } };
}

/** Which reactions on these posts the viewer has already placed. */
export async function myReactions(
  viewer: Viewer,
  postIds: string[]
): Promise<Map<string, Set<ReactionKind>>> {
  const map = new Map<string, Set<ReactionKind>>();
  if (!viewer.user || postIds.length === 0) return map;

  const rows = await db
    .select({ postId: reaction.postId, kind: reaction.kind })
    .from(reaction)
    .where(and(eq(reaction.userId, viewer.user.id), inArray(reaction.postId, postIds)));

  for (const row of rows) {
    const set = map.get(row.postId) ?? new Set<ReactionKind>();
    set.add(row.kind);
    map.set(row.postId, set);
  }

  return map;
}

/** A summary of reactions per post: how many of each. */
export async function reactionSummary(postIds: string[]) {
  if (postIds.length === 0) return new Map<string, { kind: ReactionKind; count: number }[]>();

  const rows = await db
    .select({
      postId: reaction.postId,
      kind: reaction.kind,
      count: sql<number>`count(*)::int`
    })
    .from(reaction)
    .where(inArray(reaction.postId, postIds))
    .groupBy(reaction.postId, reaction.kind);

  const map = new Map<string, { kind: ReactionKind; count: number }[]>();
  for (const row of rows) {
    const list = map.get(row.postId) ?? [];
    list.push({ kind: row.kind, count: row.count });
    map.set(row.postId, list);
  }
  return map;
}

/** Which of these posts the viewer has bookmarked. */
export async function myBookmarks(viewer: Viewer, postIds: string[]): Promise<Set<string>> {
  if (!viewer.user || postIds.length === 0) return new Set();

  const rows = await db
    .select({ postId: bookmark.postId })
    .from(bookmark)
    .where(and(eq(bookmark.userId, viewer.user.id), inArray(bookmark.postId, postIds)));

  return new Set(rows.map((row) => row.postId));
}

/** Whether the viewer is subscribed to this topic. */
export async function isSubscribed(viewer: Viewer, topicId: string): Promise<boolean> {
  if (!viewer.user) return false;

  const [row] = await db
    .select({ level: subscription.level })
    .from(subscription)
    .where(
      and(
        eq(subscription.userId, viewer.user.id),
        eq(subscription.targetType, "topic"),
        eq(subscription.targetId, topicId)
      )
    )
    .limit(1);

  return row?.level === "watching";
}

export async function toggleSubscription(
  viewer: Viewer,
  input: { targetType: SubscriptionTarget; targetId: string }
): Promise<WriteResult<{ subscribed: boolean }>> {
  if (!viewer.user) return { ok: false, error: err("signInRequired") };
  const me = viewer.user;

  const [existing] = await db
    .select({ id: subscription.id, level: subscription.level })
    .from(subscription)
    .where(
      and(
        eq(subscription.userId, me.id),
        eq(subscription.targetType, input.targetType),
        eq(subscription.targetId, input.targetId)
      )
    )
    .limit(1);

  if (existing && existing.level === "watching") {
    await db.delete(subscription).where(eq(subscription.id, existing.id));
    return { ok: true, value: { subscribed: false } };
  }

  await db
    .insert(subscription)
    .values({
      userId: me.id,
      targetType: input.targetType,
      targetId: input.targetId,
      level: "watching"
    })
    .onConflictDoUpdate({
      target: [subscription.userId, subscription.targetType, subscription.targetId],
      set: { level: "watching" }
    });

  return { ok: true, value: { subscribed: true } };
}

export async function toggleBookmark(
  viewer: Viewer,
  input: { postId: string }
): Promise<WriteResult<{ bookmarked: boolean }>> {
  if (!viewer.user) return { ok: false, error: err("signInRequired") };
  const me = viewer.user;

  const [existing] = await db
    .select({ id: bookmark.id })
    .from(bookmark)
    .where(and(eq(bookmark.userId, me.id), eq(bookmark.postId, input.postId)))
    .limit(1);

  if (existing) {
    await db.delete(bookmark).where(eq(bookmark.id, existing.id));
    return { ok: true, value: { bookmarked: false } };
  }

  await db.insert(bookmark).values({ userId: me.id, postId: input.postId });
  return { ok: true, value: { bookmarked: true } };
}

/**
 * Marking a solution. There is one solution per topic: naming a new one clears the previous
 * mark along with the reputation awarded for it.
 */
export async function markSolution(
  viewer: Viewer,
  input: { postId: string }
): Promise<WriteResult<{ solved: boolean }>> {
  if (!viewer.user) return { ok: false, error: err("signInRequired") };
  const me = viewer.user;

  const [row] = await db
    .select({
      postId: post.id,
      postAuthorId: post.authorId,
      topicId: topic.id,
      topicAuthorId: topic.authorId,
      categoryId: topic.categoryId,
      currentSolution: topic.solutionPostId,
      mode: category.mode
    })
    .from(post)
    .innerJoin(topic, eq(topic.id, post.topicId))
    .innerJoin(category, eq(category.id, topic.categoryId))
    .where(eq(post.id, input.postId))
    .limit(1);

  if (!row) return { ok: false, error: err("postNotFound") };

  if (
    !canMarkSolution(viewer, { authorId: row.topicAuthorId, categoryId: row.categoryId }, row.mode)
  ) {
    return { ok: false, error: err("solutionByAuthorOrModerator") };
  }

  const unsetting = row.currentSolution === input.postId;
  const settings = await getSettings();

  await db
    .update(topic)
    .set({
      solutionPostId: unsetting ? null : input.postId,
      solvedAt: unsetting ? null : new Date()
    })
    .where(eq(topic.id, row.topicId));

  if (!unsetting && row.postAuthorId && row.postAuthorId !== me.id) {
    await grantReputation(
      row.postAuthorId,
      "topic.solution",
      row.topicId,
      settings.reputationPerSolution
    );
    await db
      .update(user)
      .set({ solutionsCount: sql`${user.solutionsCount} + 1` })
      .where(eq(user.id, row.postAuthorId));

    await enqueue(QUEUE.awardBadges, { userId: row.postAuthorId });

    await notifyOne({
      userId: row.postAuthorId,
      actorId: me.id,
      type: "solution",
      topicId: row.topicId,
      postId: row.postId,
      data: { actorName: me.name, actorUsername: me.username }
    });
  }

  return { ok: true, value: { solved: !unsetting } };
}

/**
 * Awarding reputation. A unique index on (member, source, object) prevents awarding twice for
 * the same thing — so a repeated reaction adds nothing.
 */
export async function grantReputation(
  userId: string,
  source: string,
  sourceId: string | null,
  points: number
): Promise<void> {
  if (points === 0) return;

  const inserted = await db
    .insert(reputationEvent)
    .values({ userId, source, sourceId, points })
    .onConflictDoNothing()
    .returning({ id: reputationEvent.id });

  if (inserted.length > 0) {
    await db
      .update(user)
      .set({ reputation: sql`${user.reputation} + ${points}` })
      .where(eq(user.id, userId));

    // Reputation is a badge metric too.
    await enqueue(QUEUE.awardBadges, { userId });
  }
}
