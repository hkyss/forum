/**
 * The rules a bot is made of, exercised without a forum.
 *
 * Conditions read a subject and nothing else, and a run is a function of the bots it is given —
 * which is what lets the whole vocabulary be checked here rather than by publishing posts and
 * looking at what happened.
 */
import { describe, expect, it } from "vitest";
import { botMatches, conditionHolds } from "./conditions";
import { resolveRun } from "./run";
import type {
  LoadedBot,
  LoadedCondition,
  PostFacts,
  PostSavingSubject,
  ReportFiledSubject
} from "./types";

const NOW = new Date("2026-08-15T10:00:00Z");

function facts(overrides: Partial<PostFacts> = {}): PostFacts {
  return {
    body: "An ordinary post about nothing in particular.",
    title: null,
    isFirstPost: false,
    isEdit: false,
    categoryId: "category-1",
    tagIds: [],
    attachmentCount: 0,
    author: {
      role: "member",
      isTrusted: true,
      reputation: 40,
      postsCount: 25,
      createdAt: new Date("2020-01-01T00:00:00Z")
    },
    attemptsInWindow: 1,
    ...overrides
  };
}

function subject(overrides: Partial<PostFacts> = {}): PostSavingSubject {
  return { trigger: "post_saving", post: facts(overrides) };
}

function reported(
  report: Partial<ReportFiledSubject["report"]> = {},
  post: PostFacts | null = null
): ReportFiledSubject {
  return {
    trigger: "report_filed",
    report: {
      reason: "spam",
      targetType: "post",
      targetId: "post-1",
      openCount: 1,
      ...report
    },
    post: post ? { ...post, postId: "post-1", topicId: "topic-1" } : null
  };
}

function condition(overrides: Partial<LoadedCondition> & Pick<LoadedCondition, "kind">) {
  return {
    numberValue: null,
    flagValue: null,
    textValues: null,
    categoryIds: [],
    tagIds: [],
    ...overrides
  } satisfies LoadedCondition;
}

function bot(overrides: Partial<LoadedBot> = {}): LoadedBot {
  return {
    id: "bot-1",
    name: "Watchman",
    mode: "active",
    explanation: null,
    explanationKey: null,
    conditions: [condition({ kind: "content.words", textValues: ["spam"] })],
    actions: [{ kind: "verdict.refuse", reason: null, targetCategoryId: null, note: null }],
    ...overrides
  };
}

describe("conditions", () => {
  it("finds a word anywhere in the body, whatever the case", () => {
    const held = conditionHolds(
      condition({ kind: "content.words", textValues: ["DÉŠhevo", "spam"] }),
      subject({ body: "Купить SPAM дёшево" }),
      NOW
    );
    expect(held).toBe(true);
  });

  it("holds no word list against a post", () => {
    expect(
      conditionHolds(condition({ kind: "content.words", textValues: [] }), subject(), NOW)
    ).toBe(false);
  });

  it("survives a pattern an admin got wrong", () => {
    expect(
      conditionHolds(
        condition({ kind: "content.regex", textValues: ["([unclosed"] }),
        subject(),
        NOW
      )
    ).toBe(false);
  });

  it("counts links rather than merely noticing one", () => {
    const two = subject({ body: "see https://a.example and www.b.example" });
    expect(conditionHolds(condition({ kind: "content.moreLinksThan", numberValue: 1 }), two, NOW)).toBe(true);
    expect(conditionHolds(condition({ kind: "content.moreLinksThan", numberValue: 2 }), two, NOW)).toBe(false);
  });

  it("measures a body's length after trimming it, but its excess before", () => {
    const padded = subject({ body: "   hi   " });
    expect(conditionHolds(condition({ kind: "content.shorterThan", numberValue: 3 }), padded, NOW)).toBe(true);
    expect(conditionHolds(condition({ kind: "content.longerThan", numberValue: 7 }), padded, NOW)).toBe(true);
  });

  it("cannot answer a title condition about a reply", () => {
    expect(
      conditionHolds(condition({ kind: "title.shorterThan", numberValue: 100 }), subject(), NOW)
    ).toBe(false);
  });

  it("reads how long the author has been here", () => {
    const newcomer = subject({
      author: { ...facts().author, createdAt: new Date("2026-08-14T10:00:00Z") }
    });
    expect(conditionHolds(condition({ kind: "author.newerThanDays", numberValue: 3 }), newcomer, NOW)).toBe(true);
    expect(conditionHolds(condition({ kind: "author.newerThanDays", numberValue: 1 }), newcomer, NOW)).toBe(false);
  });

  it("tells an edit from a first save, in both directions", () => {
    const edit = subject({ isEdit: true });
    expect(conditionHolds(condition({ kind: "placement.isEdit" }), edit, NOW)).toBe(true);
    expect(
      conditionHolds(condition({ kind: "placement.isEdit", flagValue: false }), edit, NOW)
    ).toBe(false);
  });

  it("matches a placement only against the lists it was given", () => {
    expect(
      conditionHolds(
        condition({ kind: "placement.categoryIn", categoryIds: ["category-2"] }),
        subject(),
        NOW
      )
    ).toBe(false);
    expect(
      conditionHolds(
        condition({ kind: "placement.categoryIn", categoryIds: ["category-1"] }),
        subject(),
        NOW
      )
    ).toBe(true);
  });

  it("reads the attempt counter without an opinion about how it got there", () => {
    const busy = subject({ attemptsInWindow: 21 });
    expect(conditionHolds(condition({ kind: "rate.attemptsAbove", numberValue: 20 }), busy, NOW)).toBe(true);
  });

  it("refuses to answer a report condition under the saving trigger", () => {
    expect(
      conditionHolds(condition({ kind: "report.countAbove", numberValue: 0 }), subject(), NOW)
    ).toBe(false);
  });

  it("reads a report's reason and how many stand on the same target", () => {
    const flood = reported({ reason: "abuse", openCount: 4 });

    expect(
      conditionHolds(condition({ kind: "report.reasonIn", textValues: ["spam", "abuse"] }), flood, NOW)
    ).toBe(true);
    expect(conditionHolds(condition({ kind: "report.countAbove", numberValue: 3 }), flood, NOW)).toBe(true);
    expect(conditionHolds(condition({ kind: "report.countAbove", numberValue: 4 }), flood, NOW)).toBe(false);
  });

  it("reads the reported post when there is one, and nothing when there is not", () => {
    const aboutPost = reported({}, facts({ body: "купить дёшево" }));
    const aboutMember = reported({ targetType: "user", targetId: "member-1" });
    const words = condition({ kind: "content.words", textValues: ["дёшево"] });

    expect(conditionHolds(words, aboutPost, NOW)).toBe(true);
    expect(conditionHolds(words, aboutMember, NOW)).toBe(false);
  });
});

describe("matching", () => {
  it("needs every condition, not any of them", () => {
    const strict = bot({
      conditions: [
        condition({ kind: "content.words", textValues: ["spam"] }),
        condition({ kind: "author.trusted", flagValue: false })
      ]
    });

    expect(botMatches(strict, subject({ body: "spam" }), NOW)).toBe(false);
    expect(
      botMatches(strict, subject({ body: "spam", author: { ...facts().author, isTrusted: false } }), NOW)
    ).toBe(true);
  });

  it("keeps a bot with no conditions quiet rather than letting it act on everything", () => {
    expect(botMatches(bot({ conditions: [] }), subject({ body: "spam" }), NOW)).toBe(false);
  });
});

describe("a run", () => {
  const spam = subject({ body: "spam" });

  it("collapses verdicts into the strictest one asked for", () => {
    const run = resolveRun(
      [
        bot({ id: "a", actions: [action("verdict.review")] }),
        bot({ id: "b", actions: [action("verdict.refuse")] }),
        bot({ id: "c", actions: [] })
      ],
      spam,
      NOW
    );

    expect(run.verdict).toBe("refuse");
    expect(run.matches).toHaveLength(3);
  });

  it("does not care in what order the bots arrive", () => {
    const bots = [
      bot({ id: "a", actions: [action("verdict.refuse")] }),
      bot({ id: "b", actions: [action("verdict.review")] })
    ];

    expect(resolveRun(bots, spam, NOW).verdict).toBe(resolveRun([...bots].reverse(), spam, NOW).verdict);
  });

  it("records a watching bot and throws its verdict away", () => {
    const run = resolveRun([bot({ mode: "observing" })], spam, NOW);

    expect(run.verdict).toBe("allow");
    expect(run.error).toBeNull();
    expect(run.matches).toEqual([expect.objectContaining({ observing: true })]);
  });

  it("says nothing about a post no bot matched", () => {
    const run = resolveRun([bot()], subject(), NOW);
    expect(run).toEqual({ verdict: "allow", error: null, matches: [] });
  });

  it("refuses in the admin's own words when there are any", () => {
    const run = resolveRun([bot({ explanation: "  Take the phone number out.  " })], spam, NOW);
    expect(run.error).toEqual({
      key: "botRefusedWithReason",
      params: { reason: "Take the phone number out." }
    });
  });

  it("falls back to the catalogue key a pre-installed bot shipped with", () => {
    const run = resolveRun([bot({ explanationKey: "tooManyPosts" })], spam, NOW);
    expect(run.error).toEqual({ key: "tooManyPosts" });
  });

  it("ignores a key the server can no longer name", () => {
    const run = resolveRun([bot({ explanationKey: "whateverThisWas" })], spam, NOW);
    expect(run.error).toEqual({ key: "botRefused" });
  });
});

function action(kind: LoadedBot["actions"][number]["kind"]) {
  return { kind, reason: null, targetCategoryId: null, note: null };
}
