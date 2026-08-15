import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "../db";
import {
  category,
  post,
  postRevision,
  subscription,
  tag,
  topic,
  topicTag,
  user
} from "../db/schema";
import {
  NOTHING_MATCHED,
  postSavingSubject,
  recordBotFindings,
  runBots,
  type BotRun
} from "../bots";
import { firstImageOf, renderMarkdown } from "../markdown";
import { canCreateTopic, canEditPost, canReply, type Viewer } from "../permissions";
import { enqueue, QUEUE } from "../queue";
import { getSettings } from "../settings";
import { readPostAttempts, recordPostAttempt } from "./antispam";
import { attachPoll, validatePoll, type PollDraft } from "./polls";
import { tagSlug, topicHash } from "./slug";
import { err, type ForumError } from "../errors";

export type WriteResult<T> = { ok: true; value: T } | { ok: false; error: ForumError };

/** A refusing run always carries its wording; the fallback is there so the type need not lie. */
function refusal(run: BotRun): ForumError {
  return run.error ?? err("botRefused");
}

/**
 * Creating a topic and creating a reply are the only two points through which content
 * reaches the forum. Both do the same things in the same order: check rights, sift the text,
 * render markdown, write inside a transaction, broadcast the event.
 */
export async function createTopic(
  viewer: Viewer,
  input: {
    categorySlug: string;
    title: string;
    body: string;
    tagSlugs?: string[];
    /** A poll is created together with its topic and lives exactly as long. */
    poll?: PollDraft;
  }
): Promise<WriteResult<{ slug: string }>> {
  const author = viewer.user;
  if (!author) return { ok: false, error: err("signInRequired") };

  const [categoryRow] = await db
    .select()
    .from(category)
    .where(eq(category.slug, input.categorySlug))
    .limit(1);

  if (!categoryRow) return { ok: false, error: err("categoryNotFound") };
  if (!canCreateTopic(viewer, categoryRow)) {
    return { ok: false, error: err("cannotStartTopicHere") };
  }

  const settings = await getSettings();
  const title = input.title.trim();

  if (input.poll) {
    const pollError = validatePoll(input.poll);
    if (pollError) return { ok: false, error: pollError };
  }

  /*
   * How long a title or a body may be is no longer decided here: every such check is a bot now,
   * and the forum keeps none of its own beneath them — see ADR 0009. The counter is advanced
   * first and once, and the bots only read it.
   */
  const subject = await postSavingSubject(
    viewer,
    {
      body: input.body,
      title,
      isFirstPost: true,
      isEdit: false,
      categoryId: categoryRow.id,
      tags: { slugs: (input.tagSlugs ?? []).map(tagSlug) }
    },
    await recordPostAttempt(author.id)
  );

  const run = subject ? await runBots(subject) : NOTHING_MATCHED;
  if (run.verdict === "refuse") return { ok: false, error: refusal(run) };

  const rendered = await renderMarkdown(input.body);
  // The address is the identifier, so the identifier is settled before the row exists.
  const id = crypto.randomUUID();
  const slug = topicHash(id);
  const state = run.verdict === "review" ? ("pending" as const) : ("approved" as const);

  const created = await db.transaction(async (tx) => {
    const [topicRow] = await tx
      .insert(topic)
      .values({
        id,
        categoryId: categoryRow.id,
        authorId: author.id,
        title,
        slug,
        moderationState: state,
        postsCount: 1,
        lastPosterId: author.id,
        coverUrl: firstImageOf(input.body)
      })
      .returning({ id: topic.id });

    const [postRow] = await tx
      .insert(post)
      .values({
        topicId: topicRow.id,
        authorId: author.id,
        position: 1,
        bodyMarkdown: input.body,
        bodyHtml: rendered.html,
        moderationState: state
      })
      .returning({ id: post.id });

    await tx.update(topic).set({ lastPostId: postRow.id }).where(eq(topic.id, topicRow.id));

    if (input.tagSlugs?.length) {
      await attachTags(tx, topicRow.id, input.tagSlugs.slice(0, settings.maxTagsPerTopic));
    }

    if (input.poll) {
      await attachPoll(tx, topicRow.id, input.poll);
    }

    if (state === "approved") {
      await tx
        .update(category)
        .set({
          topicsCount: sql`${category.topicsCount} + 1`,
          postsCount: sql`${category.postsCount} + 1`,
          lastPostAt: new Date(),
          lastTopicId: topicRow.id
        })
        .where(eq(category.id, categoryRow.id));

      await tx
        .update(user)
        .set({
          topicsCount: sql`${user.topicsCount} + 1`,
          postsCount: sql`${user.postsCount} + 1`
        })
        .where(eq(user.id, author.id));
    }

    // An author always follows their own topic.
    await tx
      .insert(subscription)
      .values({
        userId: author.id,
        targetType: "topic",
        targetId: topicRow.id,
        level: "watching"
      })
      .onConflictDoNothing();

    return { topicId: topicRow.id, postId: postRow.id };
  });

  // Now there is something for a finding to point at. A refused post never gets this far,
  // which is why a refusal leaves no report — only the refusal.
  await recordBotFindings(run.matches, { type: "post", id: created.postId });

  await enqueue(QUEUE.fanOutPost, {
    postId: created.postId,
    topicId: created.topicId,
    authorId: author.id,
    mentionedUserIds: await resolveMentions(rendered.mentions),
    isFirstPost: true
  });

  // The author's counters changed — a badge may have caught up with a new threshold.
  await enqueue(QUEUE.awardBadges, { userId: author.id });

  if (state === "approved") {
    await enqueue(QUEUE.runBots, { trigger: "post_published", postId: created.postId });
  }

  // What the topic is about is now fixed, so it can be placed among the others.
  await enqueue(QUEUE.embedTopic, { topicId: created.topicId });

  return { ok: true, value: { slug } };
}

export async function createPost(
  viewer: Viewer,
  input: { topicId: string; body: string; replyToPostId?: string }
): Promise<WriteResult<{ position: number; topicSlug: string }>> {
  const author = viewer.user;
  if (!author) return { ok: false, error: err("signInRequired") };

  const [topicRow] = await db
    .select({
      id: topic.id,
      slug: topic.slug,
      isLocked: topic.isLocked,
      categoryId: topic.categoryId,
      state: topic.state
    })
    .from(topic)
    .where(eq(topic.id, input.topicId))
    .limit(1);

  if (!topicRow || topicRow.state === "deleted") {
    return { ok: false, error: err("topicNotFound") };
  }

  const [categoryRow] = await db
    .select()
    .from(category)
    .where(eq(category.id, topicRow.categoryId))
    .limit(1);

  if (!categoryRow) return { ok: false, error: err("categoryNotFound") };
  if (!canReply(viewer, categoryRow, topicRow)) {
    return { ok: false, error: err("cannotReplyHere") };
  }

  // A reply answers a post in this topic and no other. The link is what the topic page draws
  // "in reply to" from, and a split may have carried the post it names elsewhere since.
  if (input.replyToPostId) {
    const [parent] = await db
      .select({ id: post.id })
      .from(post)
      .where(and(eq(post.id, input.replyToPostId), eq(post.topicId, topicRow.id)))
      .limit(1);

    if (!parent) return { ok: false, error: err("postsFromAnotherTopic") };
  }

  const subject = await postSavingSubject(
    viewer,
    {
      body: input.body,
      title: null,
      isFirstPost: false,
      isEdit: false,
      categoryId: categoryRow.id,
      tags: { topicId: topicRow.id }
    },
    await recordPostAttempt(author.id)
  );

  const run = subject ? await runBots(subject) : NOTHING_MATCHED;
  if (run.verdict === "refuse") return { ok: false, error: refusal(run) };

  const rendered = await renderMarkdown(input.body);
  const state = run.verdict === "review" ? ("pending" as const) : ("approved" as const);
  const now = new Date();

  const created = await db.transaction(async (tx) => {
    /*
     * A post's position has to be unique within a topic, and two replies can arrive at the
     * same time. Locking the topic row serialises exactly those two inserts and nothing else.
     *
     * The position comes from the maximum rather than from a counter: splitting a topic takes
     * some posts away and leaves gaps in the numbering — which is how permanent links to the
     * remaining posts survive a split.
     */
    await tx.select({ id: topic.id }).from(topic).where(eq(topic.id, topicRow.id)).for("update");

    const [highest] = await tx
      .select({ position: sql<number>`coalesce(max(${post.position}), 0)::int` })
      .from(post)
      .where(eq(post.topicId, topicRow.id));

    const position = (highest?.position ?? 0) + 1;

    const [postRow] = await tx
      .insert(post)
      .values({
        topicId: topicRow.id,
        authorId: author.id,
        position,
        bodyMarkdown: input.body,
        bodyHtml: rendered.html,
        replyToPostId: input.replyToPostId ?? null,
        moderationState: state
      })
      .returning({ id: post.id });

    if (state === "approved") {
      await tx
        .update(topic)
        .set({
          postsCount: sql`${topic.postsCount} + 1`,
          lastPostAt: now,
          lastPostId: postRow.id,
          lastPosterId: author.id,
          bumpedAt: now,
          updatedAt: now
        })
        .where(eq(topic.id, topicRow.id));

      await tx
        .update(category)
        .set({ postsCount: sql`${category.postsCount} + 1`, lastPostAt: now })
        .where(eq(category.id, categoryRow.id));

      await tx
        .update(user)
        .set({ postsCount: sql`${user.postsCount} + 1` })
        .where(eq(user.id, author.id));
    } else {
      // A post awaiting review does not move the topic in the feed or change counters.
      await tx
        .update(topic)
        .set({ postsCount: sql`${topic.postsCount} + 1` })
        .where(eq(topic.id, topicRow.id));
    }

    await tx
      .insert(subscription)
      .values({
        userId: author.id,
        targetType: "topic",
        targetId: topicRow.id,
        level: "watching"
      })
      .onConflictDoNothing();

    return { postId: postRow.id, position };
  });

  await recordBotFindings(run.matches, { type: "post", id: created.postId });

  await enqueue(QUEUE.fanOutPost, {
    postId: created.postId,
    topicId: topicRow.id,
    authorId: author.id,
    mentionedUserIds: await resolveMentions(rendered.mentions),
    isFirstPost: false
  });

  await enqueue(QUEUE.awardBadges, { userId: author.id });

  /*
   * Only a post that actually reached the forum is a published one. A post held for review has
   * not been published, and it is not sent round the bots again when a moderator lets it
   * through: a bot undoing what a person just decided is not a rule, it is an argument.
   */
  if (state === "approved") {
    await enqueue(QUEUE.runBots, { trigger: "post_published", postId: created.postId });
  }

  return { ok: true, value: { position: created.position, topicSlug: topicRow.slug } };
}

export async function editPost(
  viewer: Viewer,
  input: { postId: string; body: string; reason?: string }
): Promise<WriteResult<{ topicSlug: string; position: number }>> {
  const editor = viewer.user;
  if (!editor) return { ok: false, error: err("signInRequired") };

  const [row] = await db
    .select({
      id: post.id,
      authorId: post.authorId,
      createdAt: post.createdAt,
      bodyMarkdown: post.bodyMarkdown,
      position: post.position,
      topicId: topic.id,
      topicSlug: topic.slug,
      topicTitle: topic.title,
      categoryId: topic.categoryId
    })
    .from(post)
    .innerJoin(topic, eq(topic.id, post.topicId))
    .where(eq(post.id, input.postId))
    .limit(1);

  if (!row) return { ok: false, error: err("postNotFound") };
  if (!canEditPost(viewer, row, row.categoryId)) {
    return { ok: false, error: err("cannotEditPost") };
  }

  /*
   * An edit is the same trigger as a publication: text reaching the forum is text reaching the
   * forum, and until now nothing screened it at all — a clean post could be replaced by
   * anything a minute later. The counter is only read here, not advanced: an edit is a save,
   * not a publication.
   */
  const subject = await postSavingSubject(
    viewer,
    {
      body: input.body,
      title: row.position === 1 ? row.topicTitle : null,
      isFirstPost: row.position === 1,
      isEdit: true,
      categoryId: row.categoryId,
      tags: { topicId: row.topicId }
    },
    await readPostAttempts(editor.id)
  );

  const run = subject ? await runBots(subject) : NOTHING_MATCHED;
  if (run.verdict === "refuse") return { ok: false, error: refusal(run) };

  const settings = await getSettings();
  const rendered = await renderMarkdown(input.body);
  const now = new Date();
  const withinSilentWindow =
    now.getTime() - row.createdAt.getTime() < settings.silentEditWindowMinutes * 60_000;

  await db.transaction(async (tx) => {
    // History keeps the text from BEFORE the edit, so the row is written before the update.
    await tx.insert(postRevision).values({
      postId: row.id,
      editorId: editor.id,
      bodyMarkdown: row.bodyMarkdown,
      editReason: input.reason ?? null
    });

    // The cover lives in the first post: editing the first post is what changes it.
    if (row.position === 1) {
      await tx
        .update(topic)
        .set({ coverUrl: firstImageOf(input.body) })
        .where(eq(topic.slug, row.topicSlug));
    }

    await tx
      .update(post)
      .set({
        bodyMarkdown: input.body,
        bodyHtml: rendered.html,
        updatedAt: now,
        // An edit that trips a reviewing bot sends the post back to the queue: what is on the
        // forum now is not what a moderator approved.
        ...(run.verdict === "review" ? { moderationState: "pending" as const } : {}),
        // An edit in the first minutes is not marked: typos get fixed straight away.
        ...(withinSilentWindow
          ? {}
          : {
              editedAt: now,
              editedById: editor.id,
              editCount: sql`${post.editCount} + 1`
            })
      })
      .where(eq(post.id, row.id));
  });

  await recordBotFindings(run.matches, { type: "post", id: row.id });

  // Editing the first post changes what the topic is about, so its vector no longer matches
  // the text it was made from. Replies do not: the topic is its opening question.
  if (row.position === 1) {
    await enqueue(QUEUE.embedTopic, { topicId: row.topicId });
  }

  return { ok: true, value: { topicSlug: row.topicSlug, position: row.position } };
}

/** A soft delete: the row stays so that post positions do not shift. */
export async function deletePost(
  viewer: Viewer,
  input: { postId: string; reason?: string }
): Promise<WriteResult<{ topicSlug: string }>> {
  const actor = viewer.user;
  if (!actor) return { ok: false, error: err("signInRequired") };

  const [row] = await db
    .select({
      id: post.id,
      authorId: post.authorId,
      createdAt: post.createdAt,
      position: post.position,
      topicId: topic.id,
      topicSlug: topic.slug,
      categoryId: topic.categoryId
    })
    .from(post)
    .innerJoin(topic, eq(topic.id, post.topicId))
    .where(eq(post.id, input.postId))
    .limit(1);

  if (!row) return { ok: false, error: err("postNotFound") };
  if (!canEditPost(viewer, row, row.categoryId)) {
    return { ok: false, error: err("cannotDeletePost") };
  }

  await db.transaction(async (tx) => {
    await tx
      .update(post)
      .set({
        state: "deleted",
        deletedAt: new Date(),
        deletedById: actor.id,
        deleteReason: input.reason ?? null
      })
      .where(eq(post.id, row.id));

    await refreshTopicTail(tx, row.topicId);
    await refreshCategoryCounters(tx, [row.categoryId]);
    await refreshAuthorCounters(tx, [row.authorId]);
  });

  return { ok: true, value: { topicSlug: row.topicSlug } };
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Recomputes a topic's tail: last post, counters, number of participants.
 *
 * Recomputed rather than adjusted by steps, because the events that shift these numbers —
 * deleting a post, hiding one, merging, splitting — can move the last post as well as the
 * count, and a counter that only ever grows drifts away from the posts that actually exist.
 */
export async function refreshTopicTail(tx: Tx, topicId: string): Promise<void> {
  const [last] = await tx
    .select({
      id: post.id,
      authorId: post.authorId,
      createdAt: post.createdAt
    })
    .from(post)
    .where(and(eq(post.topicId, topicId), eq(post.state, "visible")))
    .orderBy(sql`${post.position} desc`)
    .limit(1);

  // Counted over the same `visible` the tail above is picked by. A hidden post has left the
  // conversation for everyone who can read it, so it must leave the number the topic
  // advertises too: a row promising twelve replies and opening onto eleven reads as a page
  // that lost one. A post awaiting review still counts — it is `visible` and one decision away.
  const [counts] = await tx
    .select({
      posts: sql<number>`count(*)::int`,
      participants: sql<number>`count(distinct ${post.authorId})::int`
    })
    .from(post)
    .where(and(eq(post.topicId, topicId), eq(post.state, "visible")));

  await tx
    .update(topic)
    .set({
      postsCount: counts?.posts ?? 0,
      participantsCount: Math.max(1, counts?.participants ?? 1),
      lastPostId: last?.id ?? null,
      lastPosterId: last?.authorId ?? null,
      lastPostAt: last?.createdAt ?? undefined,
      updatedAt: new Date()
    })
    .where(eq(topic.id, topicId));
}

/**
 * Recomputes the totals a category shows from the topics it currently holds.
 *
 * Call it after anything that moves posts or topics across a category boundary. Only ever
 * a couple of categories are involved in one such action, so a recount is cheaper than
 * keeping every caller's arithmetic honest — and it repairs whatever drifted earlier.
 */
export async function refreshCategoryCounters(
  tx: Tx,
  categoryIds: (string | null | undefined)[]
): Promise<void> {
  const ids = [...new Set(categoryIds.filter((id): id is string => Boolean(id)))];

  for (const id of ids) {
    const [counts] = await tx
      .select({
        topics: sql<number>`count(*)::int`,
        posts: sql<number>`coalesce(sum(${topic.postsCount}), 0)::int`
      })
      .from(topic)
      .where(and(eq(topic.categoryId, id), ne(topic.state, "deleted")));

    await tx
      .update(category)
      .set({ topicsCount: counts?.topics ?? 0, postsCount: counts?.posts ?? 0 })
      .where(eq(category.id, id));
  }
}

/**
 * Recomputes what a member is credited with: posts written and topics started.
 *
 * Both numbers follow what other people can actually read. Hiding a post takes the credit away
 * and showing it gives the credit back; a merged topic stops being a conversation of its own
 * and stops counting as one; and neither a post nor a topic still awaiting review earns
 * anything until it is approved — the same line the write path draws when it counts a new one.
 *
 * Recomputed rather than stepped up and down, because a single post passes through several of
 * these events: hidden by a bot, shown by a moderator, deleted by its author. Two steps for one
 * post is exactly how a counter starts lying, and these numbers are read by the badges and by
 * the bots' thresholds for a newcomer.
 */
export async function refreshAuthorCounters(
  tx: Tx,
  authorIds: (string | null | undefined)[]
): Promise<void> {
  const ids = [...new Set(authorIds.filter((id): id is string => Boolean(id)))];

  for (const id of ids) {
    const [posts] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(post)
      .where(
        and(eq(post.authorId, id), eq(post.state, "visible"), eq(post.moderationState, "approved"))
      );

    const [topics] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(topic)
      .where(
        and(
          eq(topic.authorId, id),
          eq(topic.state, "visible"),
          eq(topic.moderationState, "approved")
        )
      );

    await tx
      .update(user)
      .set({ postsCount: posts?.count ?? 0, topicsCount: topics?.count ?? 0 })
      .where(eq(user.id, id));
  }
}

/** Tags are created on the fly: there is no separate directory anyone has to maintain. */
async function attachTags(tx: Tx, topicId: string, labels: string[]): Promise<void> {
  // The slug collapses spellings like "Intro" and "intro", while the name keeps how the tag
  // was first typed — and that is what the feed and the tag page show.
  const names = new Map<string, string>();
  for (const label of labels) {
    const slug = tagSlug(label, 40);
    const name = label.trim().replace(/\s+/g, " ").slice(0, 40);
    if (slug && name && !names.has(slug)) names.set(slug, name);
  }

  const normalized = [...names.keys()];
  if (!normalized.length) return;

  for (const [slug, name] of names) {
    await tx.insert(tag).values({ slug, name }).onConflictDoNothing({ target: tag.slug });
  }

  const rows = await tx.select({ id: tag.id }).from(tag).where(inArray(tag.slug, normalized));

  if (!rows.length) return;

  await tx
    .insert(topicTag)
    .values(rows.map((row) => ({ topicId, tagId: row.id })))
    .onConflictDoNothing();

  await tx
    .update(tag)
    .set({ topicsCount: sql`${tag.topicsCount} + 1` })
    .where(
      inArray(
        tag.id,
        rows.map((row) => row.id)
      )
    );
}

/** Names from mentions into identifiers. Ones that do not exist are simply dropped. */
async function resolveMentions(usernames: string[]): Promise<string[]> {
  if (!usernames.length) return [];

  const rows = await db
    .select({ id: user.id })
    .from(user)
    .where(and(inArray(sql`lower(${user.username})`, usernames)));

  return rows.map((row) => row.id);
}
