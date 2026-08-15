/**
 * Merging and splitting topics against a real database.
 *
 * Here data moves between rows, and one question matters: what happens to links and to what a
 * reader had already read. The checks are that positions never collide, that the posts left
 * behind are not renumbered, and that a merged topic keeps leading to wherever the conversation
 * now is.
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
import {
  clearDuplicate,
  markDuplicate,
  mergedDestination,
  mergeTopics,
  splitTopic
} from "../lib/moderation/topics";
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

  return { user: person, role, moderatedCategoryIds: [], membership: null };
}

const mod = () => viewerFor("mod", "moderator");
const member = () => viewerFor("member", "member");

/**
 * The suite writes more posts in an hour than the anti-spam limit allows. The limit is right
 * and has a test of its own; here it is only in the way, so the window is reset before every
 * write.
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
  if (!created.ok) throw new Error(created.error.key);

  const [row] = await db.select().from(topic).where(eq(topic.slug, created.value.slug));
  topicIds.push(row.id);

  for (const body of replies) {
    await resetRate();
    const sent = await createPost(member(), { topicId: row.id, body });
    if (!sent.ok) throw new Error(sent.error.key);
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

describe("merging", () => {
  it("moves posts to the end without a position collision", async () => {
    const target = await makeTopic("Тема-приёмник", ["Ответ приёмника."]);
    const source = await makeTopic("Тема-источник", ["Ответ источника.", "И ещё один."]);

    const result = await mergeTopics(mod(), { sourceId: source, targetId: target });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.moved).toBe(3);

    const positions = await positionsOf(target);

    // The destination held positions 1-2, the source landed after it: 3-5, with no gaps.
    expect(positions.map((row) => row.position)).toEqual([1, 2, 3, 4, 5]);
    expect(positions[2].body).toContain("Тема-источник");

    const [targetRow] = await db.select().from(topic).where(eq(topic.id, target));
    expect(targetRow.postsCount).toBe(5);

    const left = await positionsOf(source);
    expect(left).toHaveLength(0);
  });

  it("the source topic keeps leading to where the conversation now is", async () => {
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

  it("takes the topic off its author's count and leaves their posts alone", async () => {
    const credited = async () => {
      const [row] = await db
        .select({ topics: user.topicsCount, posts: user.postsCount })
        .from(user)
        .where(eq(user.id, ids.member));
      return row;
    };

    const target = await makeTopic("Приёмник для счётчика", ["Ответ."]);
    const source = await makeTopic("Источник для счётчика", ["Ответ."]);
    const before = await credited();

    const result = await mergeTopics(mod(), { sourceId: source, targetId: target });
    expect(result.ok).toBe(true);

    const after = await credited();
    expect(after.topics).toBe(before.topics - 1);
    // The posts moved rather than went away, so the merge owes their author nothing.
    expect(after.posts).toBe(before.posts);
  });

  it("carries read markers over with an offset", async () => {
    const target = await makeTopic("Приёмник для прочитанного", ["Ответ."]);
    const source = await makeTopic("Источник для прочитанного", ["Ответ.", "Ещё."]);

    // The reader had finished the source topic.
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

    // The source's positions moved by 2 — the read marker has to move with them.
    expect(state.lastReadPosition).toBe(5);
  });

  it("carries the source topic's subscribers over", async () => {
    const target = await makeTopic("Приёмник для подписок", []);
    const source = await makeTopic("Источник для подписок", ["Ответ."]);

    await mergeTopics(mod(), { sourceId: source, targetId: target });

    const rows = await db
      .select()
      .from(subscription)
      .where(and(eq(subscription.targetType, "topic"), eq(subscription.targetId, target)));

    // One author wrote both topics, so there is exactly one subscription, not two.
    expect(rows).toHaveLength(1);
  });

  it("will not merge a topic into itself or into an already merged one", async () => {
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
    expect(again.error.key).toBe("alreadyMerged");
  });

  it("refuses when both topics have a poll", async () => {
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
    expect(result.error.key).toBe("bothHavePolls");
  });

  it("merging is closed to a member", async () => {
    const a = await makeTopic("Недоступное объединение А", []);
    const b = await makeTopic("Недоступное объединение Б", []);

    const result = await mergeTopics(member(), { sourceId: a, targetId: b });
    expect(result.ok).toBe(false);
  });
});

describe("splitting", () => {
  it("splits out the chosen posts and numbers them from one", async () => {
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

  it("leaves the remaining posts' positions alone so links to them survive", async () => {
    const [source] = await db
      .select()
      .from(topic)
      .where(eq(topic.title, "Тема, ушедшая в сторону"))
      .limit(1);

    const left = await positionsOf(source.id);

    // Positions 3 and 4 left; the rest kept theirs, and the numbering has a gap.
    expect(left.map((row) => row.position)).toEqual([1, 2]);
    expect(source.postsCount).toBe(2);
  });

  it("does not split out the first post", async () => {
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
    expect(result.error.key).toBe("cannotSplitFirstPost");
  });

  it("does not leave the source topic empty", async () => {
    const source = await makeTopic("Тема из двух сообщений", ["Единственный ответ."]);
    const rows = await db
      .select({ id: post.id })
      .from(post)
      .where(and(eq(post.topicId, source), eq(post.position, 2)));

    // Only the second post can be taken, leaving the first — which is allowed.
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

  it("does not accept posts from another topic", async () => {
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
    expect(result.error.key).toBe("postsFromAnotherTopic");
  });

  it("breaks reply links across the split boundary", async () => {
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

    // The post replied to stayed in the original topic, so the link now leads nowhere.
    expect(moved.replyToPostId).toBeNull();
  });
});

/**
 * A duplicate is the other answer to the question a merge answers, so what these check is the
 * difference: the posts stay, the address stays, and the only things that change are a lock and
 * a pointer.
 */
describe("marking a duplicate", () => {
  it("locks the topic and points it at the original without moving anything", async () => {
    const original = await makeTopic("Оригинальный вопрос", ["Ответ."]);
    const repeat = await makeTopic("Тот же вопрос другими словами", ["Свой ответ.", "И ещё."]);

    const result = await markDuplicate(mod(), { topicId: repeat, originalId: original });
    expect(result.ok).toBe(true);

    const [row] = await db.select().from(topic).where(eq(topic.id, repeat));
    expect(row.duplicateOfId).toBe(original);
    expect(row.isLocked).toBe(true);
    expect(row.markedDuplicateAt).not.toBeNull();

    // The posts are what separates this from a merge: they never move.
    expect(await positionsOf(repeat)).toHaveLength(3);
    expect(row.state).toBe("visible");
    expect(row.mergedIntoId).toBeNull();
  });

  it("collapses a chain so the pointer always reaches the real original", async () => {
    const original = await makeTopic("Первоисточник", []);
    const first = await makeTopic("Первый повтор", []);
    const second = await makeTopic("Второй повтор", []);

    await markDuplicate(mod(), { topicId: first, originalId: original });
    await markDuplicate(mod(), { topicId: second, originalId: first });

    const [row] = await db.select().from(topic).where(eq(topic.id, second));
    expect(row.duplicateOfId).toBe(original);
  });

  it("refuses a topic as a duplicate of itself", async () => {
    const solo = await makeTopic("Сама по себе", []);
    const result = await markDuplicate(mod(), { topicId: solo, originalId: solo });
    expect(result.ok).toBe(false);
  });

  it("is closed to an ordinary member", async () => {
    const original = await makeTopic("Оригинал для участника", []);
    const repeat = await makeTopic("Повтор для участника", []);

    const result = await markDuplicate(member(), { topicId: repeat, originalId: original });
    expect(result.ok).toBe(false);
  });

  it("unlocks the topic again when the mark comes off", async () => {
    const original = await makeTopic("Оригинал для снятия", []);
    const repeat = await makeTopic("Повтор для снятия", []);

    await markDuplicate(mod(), { topicId: repeat, originalId: original });
    const cleared = await clearDuplicate(mod(), repeat);
    expect(cleared.ok).toBe(true);

    const [row] = await db.select().from(topic).where(eq(topic.id, repeat));
    expect(row.duplicateOfId).toBeNull();
    expect(row.isLocked).toBe(false);
  });
});
