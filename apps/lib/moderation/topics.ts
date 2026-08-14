import { and, asc, eq, inArray, isNull, ne, notInArray, sql } from "drizzle-orm";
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
import { uniqueTopicSlug } from "../forum/slug";
import type { WriteResult } from "../forum/write";
import { audit } from "./audit";

/**
 * Объединение и разделение тем.
 *
 * Общее правило обеих операций: постоянные ссылки должны пережить перестановку.
 * Поэтому слитая тема остаётся строкой с указанием, куда она уехала, а при
 * разделении оставшиеся сообщения сохраняют свои номера — в нумерации просто
 * появляются пропуски.
 */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function loadForModeration(viewer: Viewer, topicId: string) {
  const [row] = await db
    .select({
      id: topic.id,
      slug: topic.slug,
      title: topic.title,
      categoryId: topic.categoryId,
      state: topic.state,
      mergedIntoId: topic.mergedIntoId
    })
    .from(topic)
    .where(eq(topic.id, topicId))
    .limit(1);

  if (!row) return null;
  return isModeratorOf(viewer, row.categoryId) ? row : null;
}

/** Пересчёт хвоста темы: последнее сообщение, счётчики, число участников. */
async function refreshTopicTail(tx: Tx, topicId: string): Promise<void> {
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

  const [counts] = await tx
    .select({
      posts: sql<number>`count(*)::int`,
      participants: sql<number>`count(distinct ${post.authorId})::int`
    })
    .from(post)
    .where(and(eq(post.topicId, topicId), ne(post.state, "deleted")));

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

export async function mergeTopics(
  viewer: Viewer,
  input: { sourceId: string; targetId: string; reason?: string }
): Promise<WriteResult<{ targetSlug: string; moved: number }>> {
  const actor = viewer.user;
  if (!actor) return { ok: false, error: "Требуется вход" };

  if (input.sourceId === input.targetId) {
    return { ok: false, error: "Тему нельзя влить саму в себя" };
  }

  const source = await loadForModeration(viewer, input.sourceId);
  const target = await loadForModeration(viewer, input.targetId);

  if (!source) return { ok: false, error: "Нет прав на исходную тему или её нет" };
  if (!target) return { ok: false, error: "Нет прав на тему назначения или её нет" };
  if (source.mergedIntoId) return { ok: false, error: "Эта тема уже влита в другую" };
  if (target.mergedIntoId) return { ok: false, error: "Тема назначения сама влита в другую" };

  // Два опроса в одной теме не имеют смысла, а выбрасывать чужие голоса
  // молча — тем более. Пусть модератор решит, что делать, до объединения.
  const polls = await db
    .select({ topicId: poll.topicId })
    .from(poll)
    .where(inArray(poll.topicId, [source.id, target.id]));

  const sourceHasPoll = polls.some((row) => row.topicId === source.id);
  const targetHasPoll = polls.some((row) => row.topicId === target.id);

  if (sourceHasPoll && targetHasPoll) {
    return { ok: false, error: "В обеих темах есть опрос — объединить их нельзя" };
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

    // Прочитанное переносится со сдвигом: иначе человек, дочитавший исходную
    // тему, увидел бы её сообщения снова как новые.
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

    // Подписчики исходной темы продолжают следить за разговором.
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
     * Исходная тема не удаляется физически: по её адресу ходят ссылки. Она
     * помечается слитой и уводит на тему назначения, а из лент исчезает как
     * удалённая.
     */
    await tx
      .update(topic)
      .set({
        mergedIntoId: target.id,
        mergedAt: new Date(),
        state: "deleted",
        deletedById: actor.id,
        deleteReason: input.reason ?? "Объединена с другой темой",
        postsCount: 0
      })
      .where(eq(topic.id, source.id));

    await refreshTopicTail(tx, target.id);

    await tx
      .update(category)
      .set({ topicsCount: sql`greatest(0, ${category.topicsCount} - 1)` })
      .where(eq(category.id, source.categoryId));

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
    /** Сообщения, уезжающие в новую тему. Первое сообщение унести нельзя. */
    postIds: string[];
    title: string;
    categorySlug?: string;
    reason?: string;
  }
): Promise<WriteResult<{ slug: string; moved: number }>> {
  const actor = viewer.user;
  if (!actor) return { ok: false, error: "Требуется вход" };

  const source = await loadForModeration(viewer, input.sourceId);
  if (!source) return { ok: false, error: "Нет прав на эту тему или её нет" };

  const title = input.title.trim();
  if (title.length < 3) return { ok: false, error: "Заголовок новой темы слишком короткий" };

  const chosen = [...new Set(input.postIds)];
  if (chosen.length === 0) return { ok: false, error: "Не выбрано ни одного сообщения" };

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
    return { ok: false, error: "Некоторые сообщения не из этой темы" };
  }

  // Первое сообщение содержит саму тему: унести его значит обезглавить разговор.
  if (posts.some((item) => item.position === 1)) {
    return { ok: false, error: "Первое сообщение темы вынести нельзя" };
  }

  const [remaining] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(post)
    .where(and(eq(post.topicId, source.id), notInArray(post.id, chosen)));

  if ((remaining?.count ?? 0) === 0) {
    return { ok: false, error: "В исходной теме не останется ни одного сообщения" };
  }

  let categoryId = source.categoryId;

  if (input.categorySlug) {
    const [destination] = await db
      .select({ id: category.id })
      .from(category)
      .where(eq(category.slug, input.categorySlug))
      .limit(1);

    if (!destination) return { ok: false, error: "Категория не найдена" };
    if (!isModeratorOf(viewer, destination.id)) {
      return { ok: false, error: "Нет прав на модерацию категории назначения" };
    }
    categoryId = destination.id;
  }

  const slug = await uniqueTopicSlug(title);
  const opener = posts[0];

  const created = await db.transaction(async (tx) => {
    const [newTopic] = await tx
      .insert(topic)
      .values({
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
     * В новой теме нумерация плотная и начинается с единицы. В исходной номера
     * оставшихся сообщений не трогаются: пропуски безобидны, а ссылки вида
     * #post-7 продолжают вести туда же, куда вели.
     */
    let position = 0;
    for (const item of posts) {
      position += 1;
      await tx.update(post).set({ topicId: newTopic.id, position }).where(eq(post.id, item.id));
    }

    // Ответы, ссылавшиеся через границу разделения, теряют адресата.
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

    await tx
      .update(category)
      .set({ topicsCount: sql`${category.topicsCount} + 1` })
      .where(eq(category.id, categoryId));

    // Автор новой темы следит за ней, как если бы сам её завёл.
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
 * Куда уводит адрес слитой темы. Запрос отдельный и намеренно простой: строка
 * помечена удалённой, поэтому обычная выборка темы её не вернёт.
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

/** Сообщения темы для выбора при разделении. */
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
