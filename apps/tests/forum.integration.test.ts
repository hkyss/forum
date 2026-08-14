/**
 * Интеграционные тесты бьют по настоящему Postgres. Именно здесь ломаются
 * форумы: в правах доступа, в счётчиках и в нумерации сообщений — то есть в
 * местах, которые юнит-тест с подменённой БД не проверяет.
 *
 * Каждый тест создаёт свои данные с уникальными слагами и убирает их за собой,
 * поэтому набор можно гонять на живой базе разработки.
 */
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, sql as rawSql } from "../lib/db";
import { category, post, topic, user } from "../lib/db/schema";
import { createPost, createTopic } from "../lib/forum/write";
import { listTopics } from "../lib/forum/queries";
import type { Viewer } from "../lib/permissions";
import type { CurrentUser } from "../lib/auth/session";

const RUN = `it-${Date.now().toString(36)}`;

let memberId: string;
let moderatorId: string;
const createdTopicIds: string[] = [];

function asViewer(id: string, role: "member" | "moderator" | "admin"): Viewer {
  const person: CurrentUser = {
    id,
    name: `Тест ${role}`,
    username: `${RUN}-${role}`,
    email: `${RUN}-${role}@example.com`,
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

async function makeUser(suffix: string, role: "member" | "moderator"): Promise<string> {
  const id = `${RUN}-${suffix}`;
  await db.insert(user).values({
    id,
    name: `Тест ${suffix}`,
    username: `${RUN}-${suffix}`,
    email: `${RUN}-${suffix}@example.com`,
    emailVerified: true,
    role,
    isTrusted: true
  });
  return id;
}

beforeAll(async () => {
  memberId = await makeUser("member", "member");
  moderatorId = await makeUser("moderator", "moderator");

  await db.insert(category).values([
    {
      slug: `${RUN}-open`,
      name: "Тестовая открытая",
      position: 900,
      minRoleRead: "guest",
      minRoleCreateTopic: "member",
      minRoleReply: "member"
    },
    {
      slug: `${RUN}-staff`,
      name: "Тестовая закрытая",
      position: 901,
      mode: "qa",
      minRoleRead: "moderator",
      minRoleCreateTopic: "moderator",
      minRoleReply: "moderator"
    }
  ]);
});

afterAll(async () => {
  if (createdTopicIds.length) {
    await db.delete(post).where(inArray(post.topicId, createdTopicIds));
    await db.delete(topic).where(inArray(topic.id, createdTopicIds));
  }
  await db.delete(category).where(inArray(category.slug, [`${RUN}-open`, `${RUN}-staff`]));
  await db.delete(user).where(inArray(user.id, [memberId, moderatorId]));
  await rawSql.end();
});

describe("создание темы", () => {
  it("заводит тему с первым сообщением и считает его нулевым номером ленты", async () => {
    const viewer = asViewer(memberId, "member");

    const result = await createTopic(viewer, {
      categorySlug: `${RUN}-open`,
      title: "Интеграционная тема про счётчики",
      body: "Первое сообщение темы."
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const [row] = await db.select().from(topic).where(eq(topic.slug, result.value.slug));
    createdTopicIds.push(row.id);

    expect(row.postsCount).toBe(1);
    expect(row.authorId).toBe(memberId);

    const posts = await db.select().from(post).where(eq(post.topicId, row.id));
    expect(posts).toHaveLength(1);
    expect(posts[0].position).toBe(1);
  });

  it("не пускает участника в категорию для модераторов", async () => {
    const result = await createTopic(asViewer(memberId, "member"), {
      categorySlug: `${RUN}-staff`,
      title: "Не должна появиться",
      body: "Текст."
    });

    expect(result.ok).toBe(false);
  });
});

describe("ответы в теме", () => {
  it("нумерует сообщения подряд и двигает счётчики", async () => {
    const viewer = asViewer(memberId, "member");

    const created = await createTopic(viewer, {
      categorySlug: `${RUN}-open`,
      title: "Интеграционная тема про нумерацию",
      body: "Первое."
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const [row] = await db.select().from(topic).where(eq(topic.slug, created.value.slug));
    createdTopicIds.push(row.id);

    const second = await createPost(viewer, { topicId: row.id, body: "Второе сообщение." });
    const third = await createPost(viewer, { topicId: row.id, body: "Третье сообщение." });

    expect(second.ok && second.value.position).toBe(2);
    expect(third.ok && third.value.position).toBe(3);

    const [after] = await db.select().from(topic).where(eq(topic.id, row.id));
    expect(after.postsCount).toBe(3);
    expect(after.bumpedAt.getTime()).toBeGreaterThanOrEqual(after.createdAt.getTime());
  });

  it("параллельные ответы получают разные номера", async () => {
    const viewer = asViewer(memberId, "member");

    const created = await createTopic(viewer, {
      categorySlug: `${RUN}-open`,
      title: "Интеграционная тема про гонку",
      body: "Первое."
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const [row] = await db.select().from(topic).where(eq(topic.slug, created.value.slug));
    createdTopicIds.push(row.id);

    // Блокировка строки темы обязана сериализовать именно эти вставки.
    const results = await Promise.all([
      createPost(viewer, { topicId: row.id, body: "Одновременно раз." }),
      createPost(viewer, { topicId: row.id, body: "Одновременно два." }),
      createPost(viewer, { topicId: row.id, body: "Одновременно три." })
    ]);

    const positions = results
      .filter(
        (item): item is { ok: true; value: { position: number; topicSlug: string } } => item.ok
      )
      .map((item) => item.value.position)
      .sort((a, b) => a - b);

    expect(positions).toEqual([2, 3, 4]);
    expect(new Set(positions).size).toBe(positions.length);
  });
});

describe("видимость категорий в лентах", () => {
  it("тема из закрытой категории не попадает в ленту участнику", async () => {
    const moderator = asViewer(moderatorId, "moderator");

    const created = await createTopic(moderator, {
      categorySlug: `${RUN}-staff`,
      title: "Тема только для команды",
      body: "Внутреннее обсуждение."
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const [row] = await db.select().from(topic).where(eq(topic.slug, created.value.slug));
    createdTopicIds.push(row.id);

    const forMember = await listTopics(asViewer(memberId, "member"), { perPage: 100 });
    const forModerator = await listTopics(moderator, { perPage: 100 });

    expect(forMember.items.some((item) => item.id === row.id)).toBe(false);
    expect(forModerator.items.some((item) => item.id === row.id)).toBe(true);
  });
});
