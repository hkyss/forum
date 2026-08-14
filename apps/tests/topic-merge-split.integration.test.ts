/**
 * Объединение и разделение тем против настоящей базы.
 *
 * Здесь данные переезжают между строками, и главный вопрос один: что после
 * перестановки происходит со ссылками и с прочитанным. Проверяется, что номера
 * не сталкиваются, оставшиеся сообщения не переномеровываются, а слитая тема
 * продолжает уводить туда, где теперь разговор.
 */
import { and, asc, eq, inArray, like } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, sql as rawSql } from "../lib/db";
import {
  actionRate,
  category,
  poll,
  pollOption,
  post,
  subscription,
  topic,
  topicReadState,
  user
} from "../lib/db/schema";
import { createPost, createTopic } from "../lib/forum/write";
import { mergedDestination, mergeTopics, splitTopic } from "../lib/moderation/topics";
import type { CurrentUser } from "../lib/auth/session";
import type { Viewer } from "../lib/permissions";

const RUN = `ms-${Date.now().toString(36)}`;
const ids = { mod: `${RUN}-mod`, member: `${RUN}-member` };
const topicIds: string[] = [];

function viewerFor(key: keyof typeof ids, role: "moderator" | "member"): Viewer {
  const person: CurrentUser = {
    id: ids[key],
    name: `Тест ${key}`,
    username: `${RUN}-${key}`,
    email: `${RUN}-${key}@example.com`,
    image: null,
    role,
    locale: "ru",
    timezone: "UTC",
    reputation: 0,
    emailVerified: true,
    twoFactorEnabled: false,
    banned: false,
    mutedUntil: null,
    isTrusted: true
  };

  return { user: person, role, moderatedCategoryIds: [] };
}

const mod = () => viewerFor("mod", "moderator");
const member = () => viewerFor("member", "member");

/**
 * Набор создаёт больше сообщений в час, чем разрешает антиспам. Ограничение
 * верное и проверяется своим тестом, а здесь оно только мешает — поэтому окно
 * сбрасывается перед каждой записью.
 */
async function resetRate(): Promise<void> {
  await db.delete(actionRate).where(eq(actionRate.key, `post:${ids.member}`));
}

async function makeTopic(title: string, replies: string[]): Promise<string> {
  await resetRate();
  const created = await createTopic(member(), {
    categorySlug: `${RUN}-cat`,
    title,
    body: `Первое сообщение темы «${title}».`
  });
  if (!created.ok) throw new Error(created.error);

  const [row] = await db.select().from(topic).where(eq(topic.slug, created.value.slug));
  topicIds.push(row.id);

  for (const body of replies) {
    await resetRate();
    const sent = await createPost(member(), { topicId: row.id, body });
    if (!sent.ok) throw new Error(sent.error);
  }

  return row.id;
}

async function positionsOf(topicId: string) {
  const rows = await db
    .select({ position: post.position, body: post.bodyMarkdown })
    .from(post)
    .where(eq(post.topicId, topicId))
    .orderBy(asc(post.position));
  return rows;
}

beforeAll(async () => {
  await db.insert(user).values([
    {
      id: ids.mod,
      name: "Тест модератор",
      username: `${RUN}-mod`,
      email: `${RUN}-mod@example.com`,
      emailVerified: true,
      role: "moderator",
      isTrusted: true
    },
    {
      id: ids.member,
      name: "Тест участник",
      username: `${RUN}-member`,
      email: `${RUN}-member@example.com`,
      emailVerified: true,
      role: "member",
      isTrusted: true
    }
  ]);

  await db.insert(category).values({
    slug: `${RUN}-cat`,
    name: "Раздел для перестановок",
    position: 990,
    minRoleRead: "guest",
    minRoleCreateTopic: "member",
    minRoleReply: "member"
  });
});

afterAll(async () => {
  const polls = await db.select({ id: poll.id }).from(poll).where(inArray(poll.topicId, topicIds));
  if (polls.length) {
    await db.delete(pollOption).where(
      inArray(
        pollOption.pollId,
        polls.map((row) => row.id)
      )
    );
    await db.delete(poll).where(
      inArray(
        poll.id,
        polls.map((row) => row.id)
      )
    );
  }

  await db.delete(topicReadState).where(inArray(topicReadState.topicId, topicIds));
  await db.delete(subscription).where(inArray(subscription.targetId, topicIds));
  await db.delete(post).where(inArray(post.topicId, topicIds));
  await db.delete(topic).where(inArray(topic.id, topicIds));
  await db.delete(actionRate).where(like(actionRate.key, `%${RUN}%`));
  await db.delete(category).where(like(category.slug, `${RUN}%`));
  await db.delete(user).where(inArray(user.id, Object.values(ids)));
  await rawSql.end();
});

describe("объединение", () => {
  it("переносит сообщения в конец без столкновения номеров", async () => {
    const target = await makeTopic("Тема-приёмник", ["Ответ приёмника."]);
    const source = await makeTopic("Тема-источник", ["Ответ источника.", "И ещё один."]);

    const result = await mergeTopics(mod(), { sourceId: source, targetId: target });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.moved).toBe(3);

    const positions = await positionsOf(target);

    // Приёмник имел номера 1–2, источник встал следом: 3–5, без пропусков.
    expect(positions.map((row) => row.position)).toEqual([1, 2, 3, 4, 5]);
    expect(positions[2].body).toContain("Тема-источник");

    const [targetRow] = await db.select().from(topic).where(eq(topic.id, target));
    expect(targetRow.postsCount).toBe(5);

    const left = await positionsOf(source);
    expect(left).toHaveLength(0);
  });

  it("исходная тема продолжает уводить туда, где теперь разговор", async () => {
    const [sourceRow] = await db
      .select()
      .from(topic)
      .where(eq(topic.title, "Тема-источник"))
      .limit(1);

    expect(sourceRow.mergedIntoId).not.toBeNull();
    expect(sourceRow.state).toBe("deleted");

    const destination = await mergedDestination(sourceRow.slug);
    expect(destination).toBeTruthy();

    const [targetRow] = await db
      .select({ slug: topic.slug })
      .from(topic)
      .where(eq(topic.id, sourceRow.mergedIntoId as string));

    expect(destination).toBe(targetRow.slug);
  });

  it("переносит прочитанное со сдвигом", async () => {
    const target = await makeTopic("Приёмник для прочитанного", ["Ответ."]);
    const source = await makeTopic("Источник для прочитанного", ["Ответ.", "Ещё."]);

    // Читатель дочитал источник до конца.
    await db.insert(topicReadState).values({
      userId: ids.mod,
      topicId: source,
      lastReadPosition: 3
    });

    await mergeTopics(mod(), { sourceId: source, targetId: target });

    const [state] = await db
      .select()
      .from(topicReadState)
      .where(and(eq(topicReadState.userId, ids.mod), eq(topicReadState.topicId, target)));

    // Номера источника сдвинулись на 2 — отметка обязана сдвинуться так же.
    expect(state.lastReadPosition).toBe(5);
  });

  it("переносит подписчиков исходной темы", async () => {
    const target = await makeTopic("Приёмник для подписок", []);
    const source = await makeTopic("Источник для подписок", ["Ответ."]);

    await mergeTopics(mod(), { sourceId: source, targetId: target });

    const rows = await db
      .select()
      .from(subscription)
      .where(and(eq(subscription.targetType, "topic"), eq(subscription.targetId, target)));

    // Автор обеих тем один, поэтому подписка ровно одна, а не две.
    expect(rows).toHaveLength(1);
  });

  it("не сливает тему саму в себя и уже слитую", async () => {
    const solo = await makeTopic("Одинокая тема", []);

    const itself = await mergeTopics(mod(), { sourceId: solo, targetId: solo });
    expect(itself.ok).toBe(false);

    const [merged] = await db
      .select()
      .from(topic)
      .where(eq(topic.title, "Источник для подписок"))
      .limit(1);

    const again = await mergeTopics(mod(), { sourceId: merged.id, targetId: solo });
    expect(again.ok).toBe(false);
    if (again.ok) return;
    expect(again.error).toContain("уже влита");
  });

  it("отказывается, если опрос есть в обеих темах", async () => {
    await resetRate();
    const withPollA = await createTopic(member(), {
      categorySlug: `${RUN}-cat`,
      title: "Тема с опросом А",
      body: "Голосуем.",
      poll: { question: "Первый вопрос?", options: ["Да", "Нет"] }
    });
    await resetRate();
    const withPollB = await createTopic(member(), {
      categorySlug: `${RUN}-cat`,
      title: "Тема с опросом Б",
      body: "Голосуем.",
      poll: { question: "Второй вопрос?", options: ["Да", "Нет"] }
    });

    expect(withPollA.ok && withPollB.ok).toBe(true);
    if (!withPollA.ok || !withPollB.ok) return;

    const [rowA] = await db.select().from(topic).where(eq(topic.slug, withPollA.value.slug));
    const [rowB] = await db.select().from(topic).where(eq(topic.slug, withPollB.value.slug));
    topicIds.push(rowA.id, rowB.id);

    const result = await mergeTopics(mod(), { sourceId: rowA.id, targetId: rowB.id });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("опрос");
  });

  it("участнику объединение недоступно", async () => {
    const a = await makeTopic("Недоступное объединение А", []);
    const b = await makeTopic("Недоступное объединение Б", []);

    const result = await mergeTopics(member(), { sourceId: a, targetId: b });
    expect(result.ok).toBe(false);
  });
});

describe("разделение", () => {
  it("выносит выбранные сообщения и нумерует их с единицы", async () => {
    const source = await makeTopic("Тема, ушедшая в сторону", [
      "По делу.",
      "А вот тут началось другое.",
      "И продолжилось."
    ]);

    const posts = await positionsOf(source);
    const moving = await db
      .select({ id: post.id })
      .from(post)
      .where(and(eq(post.topicId, source), inArray(post.position, [3, 4])));

    const result = await splitTopic(mod(), {
      sourceId: source,
      postIds: moving.map((row) => row.id),
      title: "Отделившийся разговор"
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.moved).toBe(2);

    const [created] = await db.select().from(topic).where(eq(topic.slug, result.value.slug));
    topicIds.push(created.id);

    const fresh = await positionsOf(created.id);
    expect(fresh.map((row) => row.position)).toEqual([1, 2]);
    expect(created.postsCount).toBe(2);

    void posts;
  });

  it("оставшимся сообщениям номера не меняет — ссылки на них живут", async () => {
    const [source] = await db
      .select()
      .from(topic)
      .where(eq(topic.title, "Тема, ушедшая в сторону"))
      .limit(1);

    const left = await positionsOf(source.id);

    // Ушли номера 3 и 4; оставшиеся сохранили свои, в нумерации пропуск.
    expect(left.map((row) => row.position)).toEqual([1, 2]);
    expect(source.postsCount).toBe(2);
  });

  it("не выносит первое сообщение", async () => {
    const source = await makeTopic("Тема с неприкосновенным первым", ["Ответ."]);
    const [opener] = await db
      .select({ id: post.id })
      .from(post)
      .where(and(eq(post.topicId, source), eq(post.position, 1)));

    const result = await splitTopic(mod(), {
      sourceId: source,
      postIds: [opener.id],
      title: "Не должно получиться"
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("Первое сообщение");
  });

  it("не оставляет исходную тему пустой", async () => {
    const source = await makeTopic("Тема из двух сообщений", ["Единственный ответ."]);
    const rows = await db
      .select({ id: post.id })
      .from(post)
      .where(and(eq(post.topicId, source), eq(post.position, 2)));

    // Унести можно только второе, и тогда останется первое — это допустимо.
    const ok = await splitTopic(mod(), {
      sourceId: source,
      postIds: rows.map((row) => row.id),
      title: "Отделённое сообщение"
    });

    expect(ok.ok).toBe(true);
    if (ok.ok) {
      const [created] = await db.select().from(topic).where(eq(topic.slug, ok.value.slug));
      topicIds.push(created.id);
    }
  });

  it("не принимает сообщения из другой темы", async () => {
    const a = await makeTopic("Чужая тема А", ["Ответ."]);
    const b = await makeTopic("Чужая тема Б", ["Ответ."]);

    const [alien] = await db
      .select({ id: post.id })
      .from(post)
      .where(and(eq(post.topicId, b), eq(post.position, 2)));

    const result = await splitTopic(mod(), {
      sourceId: a,
      postIds: [alien.id],
      title: "Не должно получиться"
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("не из этой темы");
  });

  it("рвёт ссылки ответов через границу разделения", async () => {
    const source = await makeTopic("Тема с ответами друг другу", []);

    const [opener] = await db
      .select({ id: post.id })
      .from(post)
      .where(and(eq(post.topicId, source), eq(post.position, 1)));

    await resetRate();
    const reply = await createPost(member(), {
      topicId: source,
      body: "Отвечаю на первое.",
      replyToPostId: opener.id
    });
    expect(reply.ok).toBe(true);

    const [replyRow] = await db
      .select({ id: post.id })
      .from(post)
      .where(and(eq(post.topicId, source), eq(post.position, 2)));

    const result = await splitTopic(mod(), {
      sourceId: source,
      postIds: [replyRow.id],
      title: "Ответ уехал"
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const [created] = await db.select().from(topic).where(eq(topic.slug, result.value.slug));
    topicIds.push(created.id);

    const [moved] = await db.select().from(post).where(eq(post.id, replyRow.id));

    // Адресат остался в исходной теме, значит ссылка больше ни на что не ведёт.
    expect(moved.replyToPostId).toBeNull();
  });
});
