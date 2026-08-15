/**
 * The integration tests hit a real Postgres. This is where forums actually break: in access
 * rights, in counters and in post numbering — the places a unit test with a stubbed database
 * never reaches.
 *
 * Every test makes its own data under unique slugs and clears up after itself, so the suite can
 * be run against a live development database.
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

describe("creating a topic", () => {
  it("creates a topic with a first post and counts it as position one", async () => {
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

  it("keeps a member out of a moderators-only category", async () => {
    const result = await createTopic(asViewer(memberId, "member"), {
      categorySlug: `${RUN}-staff`,
      title: "Не должна появиться",
      body: "Текст."
    });

    expect(result.ok).toBe(false);
  });
});

describe("replies in a topic", () => {
  it("numbers posts consecutively and moves the counters", async () => {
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

  it("concurrent replies get different positions", async () => {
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

    // Locking the topic row is what has to serialise exactly these inserts.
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

describe("category visibility in feeds", () => {
  it("a topic from a closed category never reaches a member's feed", async () => {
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
