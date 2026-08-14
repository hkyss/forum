import { and, eq, inArray, sql } from "drizzle-orm";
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
import { firstImageOf, renderMarkdown } from "../markdown";
import { canCreateTopic, canEditPost, canReply, type Viewer } from "../permissions";
import { enqueue, QUEUE } from "../queue";
import { getSettings } from "../settings";
import { screenContent } from "./antispam";
import { attachPoll, validatePoll, type PollDraft } from "./polls";
import { tagSlug, uniqueTopicSlug } from "./slug";

export type WriteResult<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * Создание темы и ответа — единственные две точки, через которые контент
 * попадает на форум. Обе делают одно и то же в одном порядке: проверить права,
 * просеять текст, отрисовать markdown, записать в транзакции, разослать событие.
 */
export async function createTopic(
  viewer: Viewer,
  input: {
    categorySlug: string;
    title: string;
    body: string;
    tagSlugs?: string[];
    /** Опрос заводится вместе с темой и живёт ровно столько же. */
    poll?: PollDraft;
  }
): Promise<WriteResult<{ slug: string }>> {
  const author = viewer.user;
  if (!author) return { ok: false, error: "Требуется вход" };

  const [categoryRow] = await db
    .select()
    .from(category)
    .where(eq(category.slug, input.categorySlug))
    .limit(1);

  if (!categoryRow) return { ok: false, error: "Категория не найдена" };
  if (!canCreateTopic(viewer, categoryRow)) {
    return { ok: false, error: "В этой категории вам нельзя создавать темы" };
  }

  const settings = await getSettings();
  const title = input.title.trim();

  if (title.length < 3) return { ok: false, error: "Заголовок слишком короткий" };
  if (title.length > settings.maxTopicTitleLength) {
    return { ok: false, error: "Заголовок слишком длинный" };
  }

  if (input.poll) {
    const pollError = validatePoll(input.poll);
    if (pollError) return { ok: false, error: pollError };
  }

  const verdict = await screenContent(viewer, input.body);
  if (!verdict.allowed) return { ok: false, error: verdict.reason };

  const rendered = await renderMarkdown(input.body);
  const slug = await uniqueTopicSlug(title);
  const state = verdict.needsReview ? ("pending" as const) : ("approved" as const);

  const created = await db.transaction(async (tx) => {
    const [topicRow] = await tx
      .insert(topic)
      .values({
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

    // Автор всегда следит за собственной темой.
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

  await enqueue(QUEUE.fanOutPost, {
    postId: created.postId,
    topicId: created.topicId,
    authorId: author.id,
    mentionedUserIds: await resolveMentions(rendered.mentions),
    isFirstPost: true
  });

  // Счётчики автора изменились — бейджи могли догнать новый порог.
  await enqueue(QUEUE.awardBadges, { userId: author.id });

  return { ok: true, value: { slug } };
}

export async function createPost(
  viewer: Viewer,
  input: { topicId: string; body: string; replyToPostId?: string }
): Promise<WriteResult<{ position: number; topicSlug: string }>> {
  const author = viewer.user;
  if (!author) return { ok: false, error: "Требуется вход" };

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
    return { ok: false, error: "Тема не найдена" };
  }

  const [categoryRow] = await db
    .select()
    .from(category)
    .where(eq(category.id, topicRow.categoryId))
    .limit(1);

  if (!categoryRow) return { ok: false, error: "Категория не найдена" };
  if (!canReply(viewer, categoryRow, topicRow)) {
    return { ok: false, error: "Здесь вам нельзя отвечать" };
  }

  const verdict = await screenContent(viewer, input.body);
  if (!verdict.allowed) return { ok: false, error: verdict.reason };

  const rendered = await renderMarkdown(input.body);
  const state = verdict.needsReview ? ("pending" as const) : ("approved" as const);
  const now = new Date();

  const created = await db.transaction(async (tx) => {
    /*
     * Номер сообщения обязан быть уникальным внутри темы, а два ответа могут
     * прийти одновременно. Блокировка строки темы сериализует именно эти две
     * вставки и ничего больше.
     *
     * Номер берётся из максимума, а не из счётчика: разделение темы уносит
     * часть сообщений и оставляет в нумерации пропуски — так постоянные ссылки
     * на оставшиеся сообщения переживают разделение.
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
      // Пост на премодерации не двигает тему в ленте и не меняет счётчики.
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

  await enqueue(QUEUE.fanOutPost, {
    postId: created.postId,
    topicId: topicRow.id,
    authorId: author.id,
    mentionedUserIds: await resolveMentions(rendered.mentions),
    isFirstPost: false
  });

  await enqueue(QUEUE.awardBadges, { userId: author.id });

  return { ok: true, value: { position: created.position, topicSlug: topicRow.slug } };
}

export async function editPost(
  viewer: Viewer,
  input: { postId: string; body: string; reason?: string }
): Promise<WriteResult<{ topicSlug: string; position: number }>> {
  const editor = viewer.user;
  if (!editor) return { ok: false, error: "Требуется вход" };

  const [row] = await db
    .select({
      id: post.id,
      authorId: post.authorId,
      createdAt: post.createdAt,
      bodyMarkdown: post.bodyMarkdown,
      position: post.position,
      topicSlug: topic.slug,
      categoryId: topic.categoryId
    })
    .from(post)
    .innerJoin(topic, eq(topic.id, post.topicId))
    .where(eq(post.id, input.postId))
    .limit(1);

  if (!row) return { ok: false, error: "Сообщение не найдено" };
  if (!canEditPost(viewer, row, row.categoryId)) {
    return { ok: false, error: "Это сообщение вам нельзя править" };
  }

  const verdict = await screenContent(viewer, input.body);
  if (!verdict.allowed) return { ok: false, error: verdict.reason };

  const settings = await getSettings();
  const rendered = await renderMarkdown(input.body);
  const now = new Date();
  const withinSilentWindow =
    now.getTime() - row.createdAt.getTime() < settings.silentEditWindowMinutes * 60_000;

  await db.transaction(async (tx) => {
    // История хранит текст ДО правки, поэтому запись делается перед обновлением.
    await tx.insert(postRevision).values({
      postId: row.id,
      editorId: editor.id,
      bodyMarkdown: row.bodyMarkdown,
      editReason: input.reason ?? null
    });

    // Обложка живёт в первом посте: правка первого поста её и меняет.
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
        // Правка в первые минуты не помечается: опечатки чинят сразу.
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

  return { ok: true, value: { topicSlug: row.topicSlug, position: row.position } };
}

/** Мягкое удаление: строка остаётся, чтобы номера сообщений не поехали. */
export async function deletePost(
  viewer: Viewer,
  input: { postId: string; reason?: string }
): Promise<WriteResult<{ topicSlug: string }>> {
  const actor = viewer.user;
  if (!actor) return { ok: false, error: "Требуется вход" };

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

  if (!row) return { ok: false, error: "Сообщение не найдено" };
  if (!canEditPost(viewer, row, row.categoryId)) {
    return { ok: false, error: "Это сообщение вам нельзя удалить" };
  }

  await db
    .update(post)
    .set({
      state: "deleted",
      deletedAt: new Date(),
      deletedById: actor.id,
      deleteReason: input.reason ?? null
    })
    .where(eq(post.id, row.id));

  if (row.authorId) {
    await db
      .update(user)
      .set({ postsCount: sql`greatest(0, ${user.postsCount} - 1)` })
      .where(eq(user.id, row.authorId));
  }

  return { ok: true, value: { topicSlug: row.topicSlug } };
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Теги создаются на лету: отдельного справочника, который надо вести, нет. */
async function attachTags(tx: Tx, topicId: string, labels: string[]): Promise<void> {
  // Слаг склеивает написания вроде «Знакомство» и «знакомство», а имя хранит то,
  // как тег набрали в первый раз — его и показывают в ленте и на странице тега.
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

/** Имена из упоминаний в идентификаторы. Несуществующие просто отбрасываются. */
async function resolveMentions(usernames: string[]): Promise<string[]> {
  if (!usernames.length) return [];

  const rows = await db
    .select({ id: user.id })
    .from(user)
    .where(and(inArray(sql`lower(${user.username})`, usernames)));

  return rows.map((row) => row.id);
}
