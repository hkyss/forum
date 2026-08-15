import { and, asc, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { db } from "../db";
import {
  category,
  notification,
  poll,
  post,
  subscription,
  topic,
  topicReadState,
  topicTag
} from "../db/schema";
import { firstImageOf } from "../markdown";
import { isModeratorOf, type Viewer } from "../permissions";
import { topicHash } from "../forum/slug";
import {
  refreshAuthorCounters,
  refreshCategoryCounters,
  refreshTopicTail,
  type WriteResult
} from "../forum/write";
import { audit } from "./audit";
import { err } from "../errors";

/**
 * Merging and splitting topics.
 *
 * The rule both operations share: permanent links must survive the rearrangement. So a
 * merged topic stays as a row that records where it went, and on a split the remaining posts
 * keep their positions — the numbering simply gains gaps.
 */

async function loadForModeration(viewer: Viewer, topicId: string) {
  const [row] = await db
    .select({
      id: topic.id,
      slug: topic.slug,
      title: topic.title,
      authorId: topic.authorId,
      categoryId: topic.categoryId,
      state: topic.state,
      mergedIntoId: topic.mergedIntoId,
      duplicateOfId: topic.duplicateOfId
    })
    .from(topic)
    .where(eq(topic.id, topicId))
    .limit(1);

  if (!row) return null;
  return isModeratorOf(viewer, row.categoryId) ? row : null;
}

export async function mergeTopics(
  viewer: Viewer,
  input: { sourceId: string; targetId: string; reason?: string }
): Promise<WriteResult<{ targetSlug: string; moved: number }>> {
  const actor = viewer.user;
  if (!actor) return { ok: false, error: err("signInRequired") };

  if (input.sourceId === input.targetId) {
    return { ok: false, error: err("noMergeIntoSelf") };
  }

  const source = await loadForModeration(viewer, input.sourceId);
  const target = await loadForModeration(viewer, input.targetId);

  if (!source) return { ok: false, error: err("sourceMissingOrForbidden") };
  if (!target) return { ok: false, error: err("destinationMissingOrForbidden") };
  if (source.mergedIntoId) return { ok: false, error: err("alreadyMerged") };
  if (target.mergedIntoId) return { ok: false, error: err("destinationWasMerged") };

  // Two polls in one topic make no sense, and silently discarding other people's votes makes
  // even less. Let the moderator decide what to do before merging.
  const polls = await db
    .select({ topicId: poll.topicId })
    .from(poll)
    .where(inArray(poll.topicId, [source.id, target.id]));

  const sourceHasPoll = polls.some((row) => row.topicId === source.id);
  const targetHasPoll = polls.some((row) => row.topicId === target.id);

  if (sourceHasPoll && targetHasPoll) {
    return { ok: false, error: err("bothHavePolls") };
  }

  const moved = await db.transaction(async (tx) => {
    const [offsetRow] = await tx
      .select({ position: sql<number>`coalesce(max(${post.position}), 0)::int` })
      .from(post)
      .where(eq(post.topicId, target.id));

    const offset = offsetRow?.position ?? 0;

    const movedPosts = await tx
      .update(post)
      .set({
        topicId: target.id,
        position: sql`${post.position} + ${offset}`
      })
      .where(eq(post.topicId, source.id))
      .returning({ id: post.id });

    // Read markers move with an offset: otherwise someone who had finished the source topic
    // would see its posts again as new.
    await tx.execute(sql`
      insert into topic_read_states (user_id, topic_id, last_read_position, last_read_at)
      select user_id, ${target.id}, last_read_position + ${offset}, last_read_at
      from topic_read_states
      where topic_id = ${source.id}
      on conflict (user_id, topic_id) do update
        set last_read_position = greatest(
              topic_read_states.last_read_position,
              excluded.last_read_position
            ),
            last_read_at = greatest(topic_read_states.last_read_at, excluded.last_read_at)
    `);

    await tx.delete(topicReadState).where(eq(topicReadState.topicId, source.id));

    // Subscribers of the source topic keep following the conversation.
    await tx.execute(sql`
      insert into subscriptions (user_id, target_type, target_id, level)
      select user_id, 'topic', ${target.id}, level
      from subscriptions
      where target_type = 'topic' and target_id = ${source.id}
      on conflict (user_id, target_type, target_id) do nothing
    `);

    await tx
      .delete(subscription)
      .where(and(eq(subscription.targetType, "topic"), eq(subscription.targetId, source.id)));

    await tx.execute(sql`
      insert into topic_tags (topic_id, tag_id)
      select ${target.id}, tag_id from topic_tags where topic_id = ${source.id}
      on conflict do nothing
    `);
    await tx.delete(topicTag).where(eq(topicTag.topicId, source.id));

    if (sourceHasPoll) {
      await tx.update(poll).set({ topicId: target.id }).where(eq(poll.topicId, source.id));
    }

    await tx
      .update(notification)
      .set({ topicId: target.id })
      .where(eq(notification.topicId, source.id));

    /*
     * The source topic is not physically deleted: links travel to its address. It is marked
     * as merged, leads to the destination topic, and disappears from feeds as deleted.
     */
    await tx
      .update(topic)
      .set({
        mergedIntoId: target.id,
        mergedAt: new Date(),
        state: "deleted",
        deletedById: actor.id,
        deleteReason: input.reason ?? "Merged into another topic",
        postsCount: 0
      })
      .where(eq(topic.id, source.id));

    await refreshTopicTail(tx, target.id);
    await refreshCategoryCounters(tx, [source.categoryId, target.categoryId]);
    // The posts survive the merge and keep counting; the topic they were started under does
    // not, so whoever started it is one conversation lighter.
    await refreshAuthorCounters(tx, [source.authorId]);

    await audit(tx, {
      actorId: actor.id,
      action: "topic.merge",
      targetType: "topic",
      targetId: source.id,
      reason: input.reason,
      metadata: {
        into: target.id,
        intoSlug: target.slug,
        movedPosts: movedPosts.length,
        offset
      }
    });

    return movedPosts.length;
  });

  return { ok: true, value: { targetSlug: target.slug, moved } };
}

export async function splitTopic(
  viewer: Viewer,
  input: {
    sourceId: string;
    /** The posts moving to the new topic. The first post cannot be taken. */
    postIds: string[];
    title: string;
    categorySlug?: string;
    reason?: string;
  }
): Promise<WriteResult<{ slug: string; moved: number }>> {
  const actor = viewer.user;
  if (!actor) return { ok: false, error: err("signInRequired") };

  const source = await loadForModeration(viewer, input.sourceId);
  if (!source) return { ok: false, error: err("topicMissingOrForbidden") };

  const title = input.title.trim();
  if (title.length < 3) return { ok: false, error: err("newTitleTooShort") };

  const chosen = [...new Set(input.postIds)];
  if (chosen.length === 0) return { ok: false, error: err("noPostsSelected") };

  const posts = await db
    .select({
      id: post.id,
      position: post.position,
      authorId: post.authorId,
      body: post.bodyMarkdown,
      createdAt: post.createdAt
    })
    .from(post)
    .where(and(eq(post.topicId, source.id), inArray(post.id, chosen)))
    .orderBy(asc(post.position));

  if (posts.length !== chosen.length) {
    return { ok: false, error: err("postsFromAnotherTopic") };
  }

  // The first post carries the topic itself: taking it would behead the conversation.
  if (posts.some((item) => item.position === 1)) {
    return { ok: false, error: err("cannotSplitFirstPost") };
  }

  const [remaining] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(post)
    .where(and(eq(post.topicId, source.id), notInArray(post.id, chosen)));

  if ((remaining?.count ?? 0) === 0) {
    return { ok: false, error: err("sourceWouldBeEmpty") };
  }

  let categoryId = source.categoryId;

  if (input.categorySlug) {
    const [destination] = await db
      .select({ id: category.id })
      .from(category)
      .where(eq(category.slug, input.categorySlug))
      .limit(1);

    if (!destination) return { ok: false, error: err("categoryNotFound") };
    if (!isModeratorOf(viewer, destination.id)) {
      return { ok: false, error: err("notModeratorOfDestination") };
    }
    categoryId = destination.id;
  }

  const id = crypto.randomUUID();
  const slug = topicHash(id);
  const opener = posts[0];

  const created = await db.transaction(async (tx) => {
    const [newTopic] = await tx
      .insert(topic)
      .values({
        id,
        categoryId,
        authorId: opener.authorId,
        title,
        slug,
        createdAt: opener.createdAt,
        lastPostAt: posts[posts.length - 1].createdAt,
        bumpedAt: posts[posts.length - 1].createdAt,
        coverUrl: firstImageOf(opener.body)
      })
      .returning({ id: topic.id });

    /*
     * In the new topic the numbering is dense and starts at one. In the source topic the
     * positions of the remaining posts are left alone: gaps are harmless, and links like
     * #post-7 keep leading where they led.
     */
    let position = 0;
    for (const item of posts) {
      position += 1;
      await tx.update(post).set({ topicId: newTopic.id, position }).where(eq(post.id, item.id));
    }

    // Replies that pointed across the split boundary lose their addressee.
    await tx
      .update(post)
      .set({ replyToPostId: null })
      .where(and(eq(post.topicId, newTopic.id), notInArray(post.replyToPostId, chosen)));

    await tx
      .update(post)
      .set({ replyToPostId: null })
      .where(and(eq(post.topicId, source.id), inArray(post.replyToPostId, chosen)));

    await tx
      .update(notification)
      .set({ topicId: newTopic.id })
      .where(inArray(notification.postId, chosen));

    await refreshTopicTail(tx, newTopic.id);
    await refreshTopicTail(tx, source.id);
    await refreshCategoryCounters(tx, [categoryId, source.categoryId]);
    // Whoever wrote the post the split starts from now holds a topic they never opened.
    await refreshAuthorCounters(tx, [opener.authorId]);

    // The new topic's author follows it as if they had started it themselves.
    if (opener.authorId) {
      await tx
        .insert(subscription)
        .values({
          userId: opener.authorId,
          targetType: "topic",
          targetId: newTopic.id,
          level: "watching"
        })
        .onConflictDoNothing();
    }

    await audit(tx, {
      actorId: actor.id,
      action: "topic.split",
      targetType: "topic",
      targetId: source.id,
      reason: input.reason,
      metadata: { into: newTopic.id, intoSlug: slug, movedPosts: posts.length }
    });

    return newTopic.id;
  });

  void created;
  return { ok: true, value: { slug, moved: posts.length } };
}

/**
 * Closing a topic as a repeat of another.
 *
 * The difference from a merge is the whole point: a merge decides the second conversation was
 * not worth keeping and moves its posts away, while this decides it was — the replies stay
 * where they were written, the address keeps working, and what the topic gains is a lock and a
 * pointer at the original. Only a moderator can tell those two cases apart, so the engine never
 * marks a duplicate on its own; it only warns an author before they publish.
 */
export async function markDuplicate(
  viewer: Viewer,
  input: { topicId: string; originalId: string; reason?: string }
): Promise<WriteResult<{ originalSlug: string }>> {
  const actor = viewer.user;
  if (!actor) return { ok: false, error: err("signInRequired") };

  if (input.topicId === input.originalId) {
    return { ok: false, error: err("noDuplicateOfSelf") };
  }

  const duplicate = await loadForModeration(viewer, input.topicId);
  const original = await loadForModeration(viewer, input.originalId);

  if (!duplicate) return { ok: false, error: err("topicMissingOrForbidden") };
  if (!original) return { ok: false, error: err("originalMissingOrForbidden") };
  if (duplicate.mergedIntoId) {
    return { ok: false, error: err("topicWasMerged") };
  }
  if (original.mergedIntoId) {
    return { ok: false, error: err("originalWasMerged") };
  }

  /*
   * Chains are collapsed rather than refused. If the original is itself a duplicate, the answer
   * a reader wants is the topic at the end of the chain, not a second hop — and resolving here
   * means the column can never hold one, so nothing downstream has to walk it.
   */
  const [ultimate] = await db
    .select({ id: topic.id, slug: topic.slug })
    .from(topic)
    .where(eq(topic.id, original.duplicateOfId ?? original.id))
    .limit(1);

  if (!ultimate) return { ok: false, error: err("originalMissingOrForbidden") };
  if (ultimate.id === duplicate.id) {
    return { ok: false, error: err("noDuplicateOfSelf") };
  }

  await db.transaction(async (tx) => {
    await tx
      .update(topic)
      .set({
        duplicateOfId: ultimate.id,
        markedDuplicateAt: new Date(),
        // Locked, because the conversation continues in the original. The posts already here
        // stay readable — that is what separates this from a merge.
        isLocked: true,
        updatedAt: new Date()
      })
      .where(eq(topic.id, duplicate.id));

    await audit(tx, {
      actorId: actor.id,
      action: "topic.duplicate",
      targetType: "topic",
      targetId: duplicate.id,
      reason: input.reason ?? null,
      metadata: { originalId: ultimate.id, originalSlug: ultimate.slug }
    });
  });

  return { ok: true, value: { originalSlug: ultimate.slug } };
}

/**
 * Undoing the mark. The lock goes with it: it was placed by this action, so it is this action's
 * to remove. A topic a moderator locked for another reason and then marked would come out of
 * this unlocked, which is the cost of not keeping a second column to remember why.
 */
export async function clearDuplicate(
  viewer: Viewer,
  topicId: string
): Promise<WriteResult<{ topicId: string }>> {
  const actor = viewer.user;
  if (!actor) return { ok: false, error: err("signInRequired") };

  const row = await loadForModeration(viewer, topicId);
  if (!row) return { ok: false, error: err("topicMissingOrForbidden") };
  if (!row.duplicateOfId) return { ok: false, error: err("notADuplicate") };

  await db.transaction(async (tx) => {
    await tx
      .update(topic)
      .set({
        duplicateOfId: null,
        markedDuplicateAt: null,
        isLocked: false,
        updatedAt: new Date()
      })
      .where(eq(topic.id, topicId));

    await audit(tx, {
      actorId: actor.id,
      action: "topic.duplicate.clear",
      targetType: "topic",
      targetId: topicId,
      metadata: { was: row.duplicateOfId }
    });
  });

  return { ok: true, value: { topicId } };
}

/**
 * Where a merged topic's address leads. A separate, deliberately simple query: the row is
 * marked deleted, so an ordinary topic lookup will not return it.
 */
export async function mergedDestination(slug: string): Promise<string | null> {
  const rows = (await db.execute(sql`
    select destination.slug as slug
    from topics as source
    join topics as destination on destination.id = source.merged_into_id
    where source.slug = ${slug}
    limit 1
  `)) as unknown as { slug: string }[];

  return rows[0]?.slug ?? null;
}

/** A topic's posts, for choosing among when splitting. */
export async function postsForSplit(viewer: Viewer, topicId: string) {
  const source = await loadForModeration(viewer, topicId);
  if (!source) return [];

  return db
    .select({
      id: post.id,
      position: post.position,
      excerpt: sql<string>`left(${post.bodyMarkdown}, 160)`,
      createdAt: post.createdAt
    })
    .from(post)
    .where(and(eq(post.topicId, topicId), isNull(post.deletedAt)))
    .orderBy(asc(post.position))
    .limit(500);
}
