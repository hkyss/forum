/**
 * What a category moderator may see, against a real database.
 *
 * The rights to act and the rights to see have to end at the same line: whoever may hide a post
 * inside their own category has to keep seeing it afterwards, or it disappears from them the
 * moment they touch it — and has to keep not seeing what is hidden anywhere else.
 */
import { and, eq, inArray, like, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, sql as rawSql } from "../lib/db";
import {
  actionRate,
  category,
  categoryModerator,
  moderationAction,
  post,
  topic,
  user
} from "../lib/db/schema";
import { getTopicBySlug, listPosts } from "../lib/forum/queries";
import { createPost, createTopic } from "../lib/forum/write";
import { approvePost, setPostVisibility } from "../lib/moderation/actions";
import type { CurrentUser } from "../lib/auth/session";
import type { Viewer } from "../lib/permissions";

const RUN = `vis-${Date.now().toString(36)}`;
const ids = { mod: `${RUN}-mod`, member: `${RUN}-member` };
const categoryIds = { mine: "", other: "" };
const topicIds: string[] = [];
const slugs = { mine: "", other: "" };
const replyIds = { mine: "", other: "" };

function viewerFor(key: keyof typeof ids, moderated: string[] = []): Viewer {
  const person: CurrentUser = {
    id: ids[key],
    name: `Тест ${key}`,
    username: `${RUN}-${key}`,
    email: `${RUN}-${key}@example.com`,
    image: null,
    role: "member",
    locale: "ru",
    timezone: "UTC",
    reputation: 0,
    emailVerified: true,
    twoFactorEnabled: false,
    banned: false,
    mutedUntil: null,
    isTrusted: true
  };

  return { user: person, role: "member", moderatedCategoryIds: moderated, membership: null };
}

/** The moderator of one category only — the whole point of the suite. */
const mod = () => viewerFor("mod", [categoryIds.mine]);
/** The same account without the appointment: the control for every assertion below. */
const stranger = () => viewerFor("mod");
const author = () => viewerFor("member");

async function resetRate(): Promise<void> {
  await db.delete(actionRate).where(eq(actionRate.key, `post:${ids.member}`));
}

/** A topic with one reply, written by the plain member. The reply is what gets hidden. */
async function makeTopic(
  categorySlug: string
): Promise<{ id: string; slug: string; replyId: string }> {
  await resetRate();
  const created = await createTopic(author(), {
    categorySlug,
    title: `Тема в разделе ${categorySlug}`,
    body: "Первое сообщение темы."
  });
  if (!created.ok) throw new Error(created.error.key);

  const [row] = await db.select().from(topic).where(eq(topic.slug, created.value.slug));
  topicIds.push(row.id);

  await resetRate();
  const reply = await createPost(author(), { topicId: row.id, body: "Ответ, который скроют." });
  if (!reply.ok) throw new Error(reply.error.key);

  const [replyRow] = await db
    .select({ id: post.id })
    .from(post)
    .where(and(eq(post.topicId, row.id), eq(post.position, reply.value.position)));

  return { id: row.id, slug: row.slug, replyId: replyRow.id };
}

beforeAll(async () => {
  await db.insert(user).values([
    {
      id: ids.mod,
      name: "Тест модератор раздела",
      username: `${RUN}-mod`,
      email: `${RUN}-mod@example.com`,
      emailVerified: true,
      role: "member",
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

  const [mineCategory] = await db
    .insert(category)
    .values({
      slug: `${RUN}-mine`,
      name: "Раздел под присмотром",
      position: 980,
      minRoleRead: "guest",
      minRoleCreateTopic: "member",
      minRoleReply: "member"
    })
    .returning({ id: category.id });

  const [otherCategory] = await db
    .insert(category)
    .values({
      slug: `${RUN}-other`,
      name: "Чужой раздел",
      position: 981,
      minRoleRead: "guest",
      minRoleCreateTopic: "member",
      minRoleReply: "member"
    })
    .returning({ id: category.id });

  categoryIds.mine = mineCategory.id;
  categoryIds.other = otherCategory.id;

  await db.insert(categoryModerator).values({ categoryId: categoryIds.mine, userId: ids.mod });

  const mine = await makeTopic(`${RUN}-mine`);
  const other = await makeTopic(`${RUN}-other`);

  slugs.mine = mine.slug;
  slugs.other = other.slug;
  replyIds.mine = mine.replyId;
  replyIds.other = other.replyId;
});

afterAll(async () => {
  await db.delete(post).where(inArray(post.topicId, topicIds));
  await db.delete(topic).where(inArray(topic.id, topicIds));
  await db.delete(categoryModerator).where(inArray(categoryModerator.userId, Object.values(ids)));
  await db.delete(moderationAction).where(inArray(moderationAction.actorId, Object.values(ids)));
  await db.delete(actionRate).where(like(actionRate.key, `%${RUN}%`));
  await db.delete(category).where(like(category.slug, `${RUN}%`));
  await db.delete(user).where(inArray(user.id, Object.values(ids)));
  await rawSql.end();
});

describe("a hidden post", () => {
  it("stays in sight of the moderator who hid it", async () => {
    const hidden = await setPostVisibility(mod(), { postId: replyIds.mine, state: "hidden" });
    expect(hidden.ok).toBe(true);

    const [row] = await db
      .select({ state: post.state })
      .from(post)
      .where(eq(post.id, replyIds.mine));
    expect(row.state).toBe("hidden");

    const seen = await listPosts(mod(), topicIds[0]);
    expect(seen.items.map((item) => item.id)).toContain(replyIds.mine);
    expect(seen.total).toBe(2);
  });

  it("is gone for everyone else", async () => {
    const seen = await listPosts(stranger(), topicIds[0]);
    expect(seen.items.map((item) => item.id)).not.toContain(replyIds.mine);
    expect(seen.total).toBe(1);
  });

  it("is gone for the author who wrote it", async () => {
    // The author keeps what is merely awaiting review, so hiding is the one thing that has to
    // take a post away from them — they are the reader most likely to check it is still there.
    const seen = await listPosts(author(), topicIds[0]);
    expect(seen.items.map((item) => item.id)).not.toContain(replyIds.mine);
    expect(seen.total).toBe(1);
  });

  it("leaves the counters the topic and its category advertise", async () => {
    const counted = async () => {
      const [t] = await db
        .select({ posts: topic.postsCount })
        .from(topic)
        .where(eq(topic.id, topicIds[0]));
      const [c] = await db
        .select({ posts: category.postsCount })
        .from(category)
        .where(eq(category.id, categoryIds.mine));
      return { topic: t.posts, category: c.posts };
    };

    expect(await counted()).toEqual({ topic: 1, category: 1 });

    // And comes back with them: a change of mind has to restore the number it took away.
    const shown = await setPostVisibility(mod(), { postId: replyIds.mine, state: "visible" });
    expect(shown.ok).toBe(true);
    expect(await counted()).toEqual({ topic: 2, category: 2 });

    const again = await setPostVisibility(mod(), { postId: replyIds.mine, state: "hidden" });
    expect(again.ok).toBe(true);
  });

  it("takes the credit for it away from its author, and gives it back", async () => {
    // Read rather than assumed: the author holds posts from both topics of this run, and what
    // matters is that hiding moves the number by exactly the one post it hid.
    const credited = async () => {
      const [row] = await db
        .select({ posts: user.postsCount })
        .from(user)
        .where(eq(user.id, ids.member));
      return row.posts;
    };

    const withoutIt = await credited();

    const shown = await setPostVisibility(mod(), { postId: replyIds.mine, state: "visible" });
    expect(shown.ok).toBe(true);
    expect(await credited()).toBe(withoutIt + 1);

    const again = await setPostVisibility(mod(), { postId: replyIds.mine, state: "hidden" });
    expect(again.ok).toBe(true);
    expect(await credited()).toBe(withoutIt);
  });

  it("is still gone for the moderator outside their own category", async () => {
    await db.update(post).set({ state: "hidden" }).where(eq(post.id, replyIds.other));

    const seen = await listPosts(mod(), topicIds[1]);
    expect(seen.items.map((item) => item.id)).not.toContain(replyIds.other);
    expect(seen.total).toBe(1);
  });
});

describe("a hidden topic", () => {
  it("opens for the moderator of its category and for no one else", async () => {
    await db.update(topic).set({ state: "hidden" }).where(eq(topic.id, topicIds[0]));

    expect(await getTopicBySlug(mod(), slugs.mine)).toBeTruthy();
    expect(await getTopicBySlug(stranger(), slugs.mine)).toBeNull();
  });

  it("stays closed when it is in someone else's category", async () => {
    await db.update(topic).set({ state: "hidden" }).where(eq(topic.id, topicIds[1]));

    expect(await getTopicBySlug(mod(), slugs.other)).toBeNull();
  });
});

describe("a topic held back for review", () => {
  it("opens for everyone once its first post is approved, and counts from then on", async () => {
    const held = await makeTopic(`${RUN}-mine`);

    // What createTopic writes when a bot sends a new topic to review: the topic and the post
    // it opens with are both pending, and neither is credited to its author yet.
    await db.update(topic).set({ moderationState: "pending" }).where(eq(topic.id, held.id));
    await db
      .update(post)
      .set({ moderationState: "pending" })
      .where(and(eq(post.topicId, held.id), eq(post.position, 1)));
    await db
      .update(user)
      .set({ topicsCount: sql`greatest(0, ${user.topicsCount} - 1)` })
      .where(eq(user.id, ids.member));

    expect(await getTopicBySlug(stranger(), held.slug)).toBeNull();

    const [opener] = await db
      .select({ id: post.id })
      .from(post)
      .where(and(eq(post.topicId, held.id), eq(post.position, 1)));

    const approved = await approvePost(mod(), { postId: opener.id });
    expect(approved.ok).toBe(true);

    expect(await getTopicBySlug(stranger(), held.slug)).toBeTruthy();

    // The credited number is checked against the topics that are actually there to be read,
    // not against a remembered one: that is the whole claim the counter makes.
    const [credited] = await db
      .select({ topics: user.topicsCount })
      .from(user)
      .where(eq(user.id, ids.member));
    const [visible] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(topic)
      .where(
        and(
          eq(topic.authorId, ids.member),
          eq(topic.state, "visible"),
          eq(topic.moderationState, "approved")
        )
      );

    expect(credited.topics).toBe(visible.count);
  });
});
