/**
 * Polls against a real database. The subject here is arithmetic: changing a vote must leave no
 * trace of the old one, and with several choices allowed, "votes" and "people who voted" are
 * two different numbers.
 */
import { eq, inArray, like } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, sql as rawSql } from "../lib/db";
import { category, poll, pollOption, pollVote, post, topic, user } from "../lib/db/schema";
import { closePoll, getPoll, validatePoll, vote } from "../lib/forum/polls";
import { createTopic } from "../lib/forum/write";
import type { CurrentUser } from "../lib/auth/session";
import type { Viewer } from "../lib/permissions";

const RUN = `poll-${Date.now().toString(36)}`;

const ids = { author: `${RUN}-author`, anna: `${RUN}-anna`, boris: `${RUN}-boris` };
const topicIds: string[] = [];

let singleTopicId = "";
let multiTopicId = "";

function viewerFor(key: keyof typeof ids): Viewer {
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

  return { user: person, role: "member", moderatedCategoryIds: [], membership: null };
}

async function optionsOf(topicId: string) {
  const view = await getPoll(viewerFor("anna"), topicId);
  if (!view) throw new Error("опрос не найден");
  return view;
}

beforeAll(async () => {
  await db.insert(user).values(
    (Object.keys(ids) as (keyof typeof ids)[]).map((key) => ({
      id: ids[key],
      name: `Тест ${key}`,
      username: `${RUN}-${key}`,
      email: `${RUN}-${key}@example.com`,
      emailVerified: true,
      role: "member" as const,
      isTrusted: true
    }))
  );

  await db.insert(category).values({
    slug: `${RUN}-cat`,
    name: "Раздел для опросов",
    position: 970,
    minRoleRead: "guest",
    minRoleCreateTopic: "member",
    minRoleReply: "member"
  });

  const single = await createTopic(viewerFor("author"), {
    categorySlug: `${RUN}-cat`,
    title: "Опрос с одним выбором",
    body: "Голосуем.",
    poll: { question: "Какой вариант?", options: ["Первый", "Второй", "Третий"] }
  });
  if (!single.ok) throw new Error(single.error.key);
  const [singleRow] = await db.select().from(topic).where(eq(topic.slug, single.value.slug));
  singleTopicId = singleRow.id;
  topicIds.push(singleRow.id);

  const multi = await createTopic(viewerFor("author"), {
    categorySlug: `${RUN}-cat`,
    title: "Опрос с несколькими выборами",
    body: "Голосуем.",
    poll: {
      question: "Что берём?",
      options: ["Хлеб", "Молоко", "Сыр", "Чай"],
      maxChoices: 2,
      isAnonymous: true
    }
  });
  if (!multi.ok) throw new Error(multi.error.key);
  const [multiRow] = await db.select().from(topic).where(eq(topic.slug, multi.value.slug));
  multiTopicId = multiRow.id;
  topicIds.push(multiRow.id);
});

afterAll(async () => {
  const polls = await db.select({ id: poll.id }).from(poll).where(inArray(poll.topicId, topicIds));
  const pollIds = polls.map((row) => row.id);

  if (pollIds.length) {
    await db.delete(pollVote).where(inArray(pollVote.pollId, pollIds));
    await db.delete(pollOption).where(inArray(pollOption.pollId, pollIds));
    await db.delete(poll).where(inArray(poll.id, pollIds));
  }

  await db.delete(post).where(inArray(post.topicId, topicIds));
  await db.delete(topic).where(inArray(topic.id, topicIds));
  await db.delete(category).where(like(category.slug, `${RUN}%`));
  await db.delete(user).where(inArray(user.id, Object.values(ids)));
  await rawSql.end();
});

describe("validation before creating", () => {
  it("requires at least two different options", () => {
    expect(validatePoll({ question: "Вопрос?", options: ["Один"] })?.key).toBe(
      "pollNeedsTwoOptions"
    );
    // Repeats collapse, so two identical options are one option.
    expect(validatePoll({ question: "Вопрос?", options: ["Да", "да"] })?.key).toBe(
      "pollNeedsTwoOptions"
    );
  });

  it("will not let more options be chosen than exist", () => {
    expect(validatePoll({ question: "Вопрос?", options: ["А", "Б"], maxChoices: 3 })?.key).toBe(
      "pollMaxChoicesRange"
    );
  });

  it("lets a normal poll through", () => {
    expect(validatePoll({ question: "Вопрос?", options: ["А", "Б", "В"] })).toBeNull();
  });
});

describe("a single-choice poll", () => {
  it("is created with the topic and starts empty", async () => {
    const view = await optionsOf(singleTopicId);

    expect(view.question).toBe("Какой вариант?");
    expect(view.options).toHaveLength(3);
    expect(view.votesCount).toBe(0);
    expect(view.canVote).toBe(true);
  });

  it("counts a vote and shows the voter their choice", async () => {
    const view = await optionsOf(singleTopicId);
    const first = view.options[0].id;

    const result = await vote(viewerFor("anna"), { pollId: view.id, optionIds: [first] });
    expect(result.ok).toBe(true);

    const after = await optionsOf(singleTopicId);
    expect(after.votesCount).toBe(1);
    expect(after.options[0].votesCount).toBe(1);
    expect(after.myChoices).toEqual([first]);
    expect(after.options[0].share).toBe(1);
  });

  it("changing a vote leaves no trace on the previous option", async () => {
    const view = await optionsOf(singleTopicId);
    const second = view.options[1].id;

    await vote(viewerFor("anna"), { pollId: view.id, optionIds: [second] });

    const after = await optionsOf(singleTopicId);
    expect(after.options[0].votesCount).toBe(0);
    expect(after.options[1].votesCount).toBe(1);
    // Still one person who voted, not two.
    expect(after.votesCount).toBe(1);
  });

  it("an empty choice withdraws the vote", async () => {
    const view = await optionsOf(singleTopicId);

    await vote(viewerFor("anna"), { pollId: view.id, optionIds: [] });

    const after = await optionsOf(singleTopicId);
    expect(after.votesCount).toBe(0);
    expect(after.myChoices).toEqual([]);
    expect(after.options.every((option) => option.votesCount === 0)).toBe(true);
  });

  it("does not accept more than one option", async () => {
    const view = await optionsOf(singleTopicId);

    const result = await vote(viewerFor("anna"), {
      pollId: view.id,
      optionIds: [view.options[0].id, view.options[1].id]
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.key).toBe("tooManyChoices");
  });

  it("does not accept an option from another poll", async () => {
    const single = await optionsOf(singleTopicId);
    const other = await optionsOf(multiTopicId);

    const result = await vote(viewerFor("anna"), {
      pollId: single.id,
      optionIds: [other.options[0].id]
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.key).toBe("optionNotInPoll");
  });
});

describe("a multiple-choice poll", () => {
  it("tells votes apart from voters", async () => {
    const view = await optionsOf(multiTopicId);

    await vote(viewerFor("anna"), {
      pollId: view.id,
      optionIds: [view.options[0].id, view.options[1].id]
    });
    await vote(viewerFor("boris"), {
      pollId: view.id,
      optionIds: [view.options[1].id]
    });

    const after = await optionsOf(multiTopicId);

    expect(after.options[0].votesCount).toBe(1);
    expect(after.options[1].votesCount).toBe(2);
    // Three votes but two voters — the poll's counter counts people.
    expect(after.votesCount).toBe(2);
  });

  it("an anonymous poll does not reveal names", async () => {
    const view = await optionsOf(multiTopicId);

    expect(view.isAnonymous).toBe(true);
    expect(view.options.every((option) => option.voters.length === 0)).toBe(true);
  });
});

describe("closing", () => {
  it("an outsider cannot close it", async () => {
    const view = await optionsOf(multiTopicId);

    const result = await closePoll(viewerFor("anna"), view.id);
    expect(result.ok).toBe(false);
  });

  it("the topic author closes it and voting stops", async () => {
    const view = await optionsOf(multiTopicId);

    const closed = await closePoll(viewerFor("author"), view.id);
    expect(closed.ok).toBe(true);

    const after = await optionsOf(multiTopicId);
    expect(after.isClosed).toBe(true);
    expect(after.canVote).toBe(false);

    const attempt = await vote(viewerFor("boris"), {
      pollId: view.id,
      optionIds: [after.options[2].id]
    });
    expect(attempt.ok).toBe(false);

    // Results stay visible after closing — otherwise the vote was pointless.
    expect(after.votesCount).toBe(2);
  });
});
