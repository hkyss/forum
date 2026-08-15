/**
 * The engine against a real forum. The rules themselves are checked without a database in
 * lib/bots/bots.test.ts; what is checked here is the wiring — that a bot standing in the write
 * path actually stops a post, that watching stops nothing and still leaves a trace, and that an
 * edit is screened, which before bots it never was.
 */
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { invalidateBots, recordBotFindings, runBots } from "../lib/bots";
import { applyBotActions } from "../lib/bots/apply";
import { postPublishedSubject, reportFiledSubject } from "../lib/bots/subject";
import { db, sql as rawSql } from "../lib/db";
import {
  actionRate,
  bot,
  botAction,
  botCondition,
  category,
  moderationAction,
  post,
  report,
  topic,
  user
} from "../lib/db/schema";
import { createPost, createTopic, editPost } from "../lib/forum/write";
import { fileReport } from "../lib/moderation/actions";
import type { CurrentUser } from "../lib/auth/session";
import type { Viewer } from "../lib/permissions";

const RUN = `bot-${Date.now().toString(36)}`;
const AUTHOR = `${RUN}-author`;
const REPORTER = `${RUN}-reporter`;

const botIds: string[] = [];
const topicIds: string[] = [];

function viewer(id: string = AUTHOR): Viewer {
  const person: CurrentUser = {
    id,
    name: "Тест автор",
    username: `${RUN}-${id === AUTHOR ? "author" : "reporter"}`,
    email: `${id}@example.com`,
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

  return { user: person, role: "member", moderatedCategoryIds: [], membership: null };
}

/** A bot of one condition and one or two actions, which is all these cases need. */
async function makeBot(input: {
  name: string;
  mode: "off" | "observing" | "active";
  trigger?: "post_saving" | "post_published" | "report_filed";
  word?: string;
  condition?: { kind: "report.countAbove"; numberValue: number };
  actions: (
    | "verdict.refuse"
    | "verdict.review"
    | "report.raise"
    | "post.hide"
    | "topic.lock"
  )[];
  explanation?: string;
}): Promise<string> {
  const [row] = await db
    .insert(bot)
    .values({
      name: input.name,
      trigger: input.trigger ?? "post_saving",
      mode: input.mode,
      explanation: input.explanation ?? null
    })
    .returning({ id: bot.id });

  await db.insert(botCondition).values(
    input.condition
      ? { botId: row.id, ...input.condition }
      : { botId: row.id, kind: "content.words" as const, textValues: [input.word ?? ""] }
  );

  await db.insert(botAction).values(
    input.actions.map((kind, position) => ({
      botId: row.id,
      kind,
      reason: kind === "report.raise" ? ("spam" as const) : null,
      position
    }))
  );

  botIds.push(row.id);
  invalidateBots();
  return row.id;
}

beforeAll(async () => {
  await db.insert(user).values([
    {
      id: AUTHOR,
      name: "Тест автор",
      username: `${RUN}-author`,
      email: `${AUTHOR}@example.com`,
      emailVerified: true,
      role: "member",
      // Trusted, so that the forum's own newcomer bot has nothing to say about these posts.
      isTrusted: true
    },
    {
      id: REPORTER,
      name: "Тест жалобщик",
      username: `${RUN}-reporter`,
      email: `${REPORTER}@example.com`,
      emailVerified: true,
      role: "member",
      isTrusted: true
    }
  ]);

  await db.insert(category).values({
    slug: `${RUN}-cat`,
    name: "Ботовая",
    position: 960,
    minRoleRead: "guest",
    minRoleCreateTopic: "member",
    minRoleReply: "member"
  });
});

afterAll(async () => {
  if (topicIds.length) {
    await db.delete(post).where(inArray(post.topicId, topicIds));
    await db.delete(topic).where(inArray(topic.id, topicIds));
  }
  await db.delete(report).where(eq(report.reporterId, REPORTER));
  if (botIds.length) {
    await db.delete(report).where(inArray(report.botId, botIds));
    // The audit points at a bot with a restricting reference — on purpose, so a bot cannot be
    // deleted out from under its own history. A test cleans up in the same order.
    await db.delete(moderationAction).where(inArray(moderationAction.botId, botIds));
    await db.delete(bot).where(inArray(bot.id, botIds));
  }
  await db.delete(category).where(eq(category.slug, `${RUN}-cat`));
  await db.delete(user).where(inArray(user.id, [AUTHOR, REPORTER]));
  await db.delete(actionRate).where(inArray(actionRate.key, [`post:${AUTHOR}`, `report:${REPORTER}`]));
  invalidateBots();
  await rawSql.end();
});

async function startTopic(body: string, title = "Заголовок для ботов") {
  const result = await createTopic(viewer(), {
    categorySlug: `${RUN}-cat`,
    title,
    body
  });

  if (result.ok) {
    const [row] = await db
      .select({ id: topic.id })
      .from(topic)
      .where(eq(topic.slug, result.value.slug))
      .limit(1);
    if (row) topicIds.push(row.id);
  }

  return result;
}

describe("a bot in the write path", () => {
  it("refuses a post in the words its admin chose", async () => {
    await makeBot({
      name: `${RUN} guard`,
      mode: "active",
      word: "запретное",
      actions: ["verdict.refuse"],
      explanation: "Так у нас не пишут"
    });

    const refused = await startTopic("Тут есть ЗАПРЕТНОЕ слово, и не одно");

    expect(refused.ok).toBe(false);
    expect(refused.ok === false && refused.error).toEqual({
      key: "botRefusedWithReason",
      params: { reason: "Так у нас не пишут" }
    });
  });

  it("lets through what it was not asked about", async () => {
    const allowed = await startTopic("Совершенно безобидный текст про погоду");
    expect(allowed.ok).toBe(true);
  });

  it("takes a post out of the feed and tells the moderator why", async () => {
    const botId = await makeBot({
      name: `${RUN} reviewer`,
      mode: "active",
      word: "подозрительное",
      actions: ["verdict.review", "report.raise"]
    });

    const started = await startTopic("Тут подозрительное слово");
    expect(started.ok).toBe(true);

    const [row] = await db
      .select({ id: post.id, moderationState: post.moderationState })
      .from(post)
      .where(eq(post.topicId, topicIds[topicIds.length - 1]))
      .limit(1);

    expect(row.moderationState).toBe("pending");

    const raised = await db.select().from(report).where(eq(report.botId, botId));
    expect(raised).toHaveLength(1);
    expect(raised[0]).toMatchObject({
      state: "open",
      reporterId: null,
      targetType: "post",
      targetId: row.id,
      reason: "spam"
    });
  });

  it("changes nothing while it is watching, and writes down what it would have done", async () => {
    const botId = await makeBot({
      name: `${RUN} observer`,
      mode: "observing",
      word: "наблюдаемое",
      actions: ["verdict.refuse"]
    });

    const published = await startTopic("Тут наблюдаемое слово");
    expect(published.ok).toBe(true);

    const [row] = await db
      .select({ id: post.id, moderationState: post.moderationState })
      .from(post)
      .where(eq(post.topicId, topicIds[topicIds.length - 1]))
      .limit(1);

    expect(row.moderationState).toBe("approved");

    const traces = await db.select().from(report).where(eq(report.botId, botId));
    expect(traces).toHaveLength(1);
    // Out of the queue: the moderator's list reads open reports, and this is not one.
    expect(traces[0].state).toBe("observed");
    expect(traces[0].targetId).toBe(row.id);
  });

  it("is silent when it is off", async () => {
    await makeBot({
      name: `${RUN} disabled`,
      mode: "off",
      word: "выключенное",
      actions: ["verdict.refuse"]
    });

    const published = await startTopic("Тут выключенное слово");
    expect(published.ok).toBe(true);
  });

  it("screens an edit, which is how a clean post used to become anything at all", async () => {
    await makeBot({
      name: `${RUN} editguard`,
      mode: "active",
      word: "подменённое",
      actions: ["verdict.refuse"]
    });

    const started = await startTopic("Совершенно честный первый текст");
    expect(started.ok).toBe(true);

    const created = await createPost(viewer(), {
      topicId: topicIds[topicIds.length - 1],
      body: "И честный ответ"
    });
    expect(created.ok).toBe(true);

    const [reply] = await db
      .select({ id: post.id })
      .from(post)
      .where(eq(post.topicId, topicIds[topicIds.length - 1]))
      .orderBy(post.position);

    const edited = await editPost(viewer(), {
      postId: reply.id,
      body: "А теперь тут подменённое слово"
    });

    expect(edited.ok).toBe(false);

    const [unchanged] = await db
      .select({ bodyMarkdown: post.bodyMarkdown })
      .from(post)
      .where(eq(post.id, reply.id))
      .limit(1);

    // A refused edit leaves the post as it was.
    expect(unchanged.bodyMarkdown).toBe("Совершенно честный первый текст");
  });
});

/**
 * The worker's half. The queue itself is pg-boss's business; what is checked here is the pass
 * the worker performs once it takes a job — gathering the subject from the forum as it stands,
 * running the bots and carrying out what they asked for.
 */
describe("a bot after the fact", () => {
  it("hides a published post and signs the audit entry with its own name", async () => {
    const botId = await makeBot({
      name: `${RUN} hider`,
      mode: "active",
      trigger: "post_published",
      word: "поздно",
      actions: ["post.hide"]
    });

    const started = await startTopic("Это станет ясно поздно");
    expect(started.ok).toBe(true);

    const [row] = await db
      .select({ id: post.id, topicId: post.topicId })
      .from(post)
      .where(eq(post.topicId, topicIds[topicIds.length - 1]))
      .limit(1);

    const subject = await postPublishedSubject(row.id);
    expect(subject).not.toBeNull();

    const run = await runBots(subject!);
    await applyBotActions(run.matches, {
      postId: subject!.postId,
      topicId: subject!.topicId,
      categoryId: subject!.post.categoryId
    });

    const [hidden] = await db
      .select({ state: post.state })
      .from(post)
      .where(eq(post.id, row.id))
      .limit(1);
    expect(hidden.state).toBe("hidden");

    const [entry] = await db
      .select()
      .from(moderationAction)
      .where(and(eq(moderationAction.botId, botId), eq(moderationAction.targetId, row.id)));

    // The same name a moderator's hiding writes, under a different column.
    expect(entry).toMatchObject({ action: "post.hide", actorId: null, targetType: "post" });
  });

  it("counts the reports standing on a target and reads the post behind them", async () => {
    const started = await startTopic("Тема, на которую пожалуются");
    expect(started.ok).toBe(true);

    const [row] = await db
      .select({ id: post.id })
      .from(post)
      .where(eq(post.topicId, topicIds[topicIds.length - 1]))
      .limit(1);

    const filed = await fileReport(viewer(REPORTER), {
      targetType: "post",
      targetId: row.id,
      reason: "spam"
    });
    expect(filed.ok).toBe(true);

    const subject = await reportFiledSubject(filed.ok ? filed.value.id : "");
    expect(subject?.report).toMatchObject({ reason: "spam", targetType: "post", openCount: 1 });
    // The post behind the report is readable, so a bot may judge the content and not only the
    // complaint about it.
    expect(subject?.post?.body).toBe("Тема, на которую пожалуются");
  });

  it("acts on a complaint about a member without a post to act on", async () => {
    const botId = await makeBot({
      name: `${RUN} escalator`,
      mode: "active",
      trigger: "report_filed",
      condition: { kind: "report.countAbove", numberValue: 0 },
      actions: ["report.raise"]
    });

    const filed = await fileReport(viewer(REPORTER), {
      targetType: "user",
      targetId: AUTHOR,
      reason: "abuse"
    });
    expect(filed.ok).toBe(true);

    const subject = await reportFiledSubject(filed.ok ? filed.value.id : "");
    expect(subject?.post).toBeNull();

    const run = await runBots(subject!);
    await recordBotFindings(run.matches, {
      type: subject!.report.targetType,
      id: subject!.report.targetId
    });

    const raised = await db.select().from(report).where(eq(report.botId, botId));
    expect(raised).toHaveLength(1);
    expect(raised[0]).toMatchObject({ targetType: "user", targetId: AUTHOR, state: "open" });
  });
});
