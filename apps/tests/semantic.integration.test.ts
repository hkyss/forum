/**
 * The semantic layer against a real database — pgvector included, because the parts worth
 * checking are the ones only Postgres can answer: what the distance operator ranks first, and
 * whether a neighbour a reader is not allowed to see can reach them anyway.
 *
 * The vectors are written by hand rather than produced by a model. A model would make the test
 * slow, non-deterministic and dependent on a download, and would check nothing extra: what is
 * being tested here is what the forum does with a vector, not how the vector was made.
 */
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, sql as rawSql } from "../lib/db";
import { category, post, tag, topic, topicEmbedding, topicTag, user } from "../lib/db/schema";
import {
  DUPLICATE_MAX_DISTANCE,
  EMBEDDING_DIMENSIONS,
  SIMILAR_MAX_DISTANCE
} from "../lib/embeddings/config";
import { similarTopics, topicHintsFor } from "../lib/embeddings/queries";
import type { CurrentUser } from "../lib/auth/session";
import type { Viewer } from "../lib/permissions";

const RUN = `sem-${Date.now().toString(36)}`;

const ids = { member: `${RUN}-member`, admin: `${RUN}-admin` };
const categoryIds: string[] = [];
const topicIds: string[] = [];

function viewerFor(key: keyof typeof ids, role: "admin" | "member"): Viewer {
  const person: CurrentUser = {
    id: ids[key],
    name: `Test ${key}`,
    username: `${RUN}-${key}`,
    email: `${RUN}-${key}@example.com`,
    image: null,
    role,
    locale: "en",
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

const member = () => viewerFor("member", "member");
const guest = (): Viewer => ({
  user: null,
  role: "guest",
  moderatedCategoryIds: [],
  membership: null
});

/**
 * A vector at a chosen angle from the first axis. Cosine distance between two of them is then
 * a number this test can state outright: `direction(0)` and `direction(x)` are `1 - cos(x)`
 * apart, which is what puts a topic inside or outside a threshold on purpose.
 */
function direction(radians: number): number[] {
  const values = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  values[0] = Math.cos(radians);
  values[1] = Math.sin(radians);
  return values;
}

/**
 * A neighbour placed at an exact cosine distance from `direction(0)`.
 *
 * The fixtures are positioned relative to the thresholds rather than at fixed angles, because
 * the thresholds are calibration and calibration moves: they are numbers measured against real
 * content, and `lib/embeddings/config.ts` says as much. A test pinned to raw angles would go
 * red on a tuning change without a single behaviour having broken.
 */
function atDistance(distance: number): number[] {
  return direction(Math.acos(1 - distance));
}

/** Comfortably inside the duplicate cut — the same question, worded differently. */
const TWIN = atDistance(DUPLICATE_MAX_DISTANCE / 2);
/** Past the duplicate cut, inside the similar one: worth reading, not worth warning about. */
const NEIGHBOUR = atDistance((DUPLICATE_MAX_DISTANCE + SIMILAR_MAX_DISTANCE) / 2);
/** Beyond every cut. */
const STRANGER = atDistance(SIMILAR_MAX_DISTANCE * 3);

async function seedTopic(input: {
  categoryIndex: number;
  title: string;
  vector: number[] | null;
  tags?: string[];
}): Promise<string> {
  const [row] = await db
    .insert(topic)
    .values({
      categoryId: categoryIds[input.categoryIndex]!,
      authorId: ids.member,
      title: input.title,
      slug: `${RUN}-${topicIds.length}`,
      postsCount: 1,
      lastPosterId: ids.member
    })
    .returning({ id: topic.id });

  const topicId = row!.id;
  topicIds.push(topicId);

  await db.insert(post).values({
    topicId,
    authorId: ids.member,
    position: 1,
    bodyMarkdown: input.title,
    bodyHtml: `<p>${input.title}</p>`
  });

  if (input.vector) {
    await db.insert(topicEmbedding).values({
      topicId,
      model: "test",
      dimensions: EMBEDDING_DIMENSIONS,
      contentHash: `${RUN}-${topicIds.length}`,
      embedding: input.vector
    });
  }

  for (const label of input.tags ?? []) {
    const slug = `${RUN}-${label}`;
    const [tagRow] = await db
      .insert(tag)
      .values({ slug, name: label })
      .onConflictDoNothing({ target: tag.slug })
      .returning({ id: tag.id });

    const id =
      tagRow?.id ??
      (await db.select({ id: tag.id }).from(tag).where(eq(tag.slug, slug)).limit(1))[0]!.id;

    await db.insert(topicTag).values({ topicId, tagId: id }).onConflictDoNothing();
  }

  return topicId;
}

beforeAll(async () => {
  await db.insert(user).values(
    (Object.keys(ids) as (keyof typeof ids)[]).map((key) => ({
      id: ids[key],
      name: `Test ${key}`,
      username: `${RUN}-${key}`,
      email: `${RUN}-${key}@example.com`,
      emailVerified: true,
      role: key === "admin" ? ("admin" as const) : ("member" as const),
      isTrusted: true
    }))
  );

  const open = await db
    .insert(category)
    .values({ name: `${RUN} open`, slug: `${RUN}-open`, position: 900 })
    .returning({ id: category.id });

  const closed = await db
    .insert(category)
    .values({
      name: `${RUN} closed`,
      slug: `${RUN}-closed`,
      position: 901,
      minRoleRead: "moderator"
    })
    .returning({ id: category.id });

  categoryIds.push(open[0]!.id, closed[0]!.id);

  // Three neighbours around one point, each a known angle away, plus one in a category an
  // ordinary member cannot read.
  await seedTopic({ categoryIndex: 0, title: "origin", vector: direction(0), tags: ["postgres"] });
  await seedTopic({
    categoryIndex: 0,
    title: "very close",
    vector: TWIN,
    tags: ["postgres", "indexes"]
  });
  await seedTopic({
    categoryIndex: 0,
    title: "related",
    vector: NEIGHBOUR,
    tags: ["postgres"]
  });
  await seedTopic({
    categoryIndex: 0,
    title: "unrelated",
    vector: STRANGER,
    tags: ["cooking"]
  });
  await seedTopic({
    categoryIndex: 1,
    title: "secret twin",
    vector: TWIN,
    tags: ["secrets"]
  });
  await seedTopic({ categoryIndex: 0, title: "not embedded yet", vector: null });
});

afterAll(async () => {
  await db.delete(topicTag).where(inArray(topicTag.topicId, topicIds));
  await db
    .delete(tag)
    .where(
      inArray(tag.slug, [`${RUN}-postgres`, `${RUN}-indexes`, `${RUN}-cooking`, `${RUN}-secrets`])
    );
  await db.delete(topicEmbedding).where(inArray(topicEmbedding.topicId, topicIds));
  await db.delete(post).where(inArray(post.topicId, topicIds));
  await db.delete(topic).where(inArray(topic.id, topicIds));
  await db.delete(category).where(inArray(category.id, categoryIds));
  await db.delete(user).where(inArray(user.id, Object.values(ids)));
  await rawSql.end();
});

describe("similar topics", () => {
  it("ranks by distance and never offers the topic itself", async () => {
    const found = await similarTopics(member(), topicIds[0]!);
    const titles = found.map((row) => row.title);

    expect(titles).not.toContain("origin");
    expect(titles.slice(0, 2)).toEqual(["very close", "related"]);
    expect(found[0]!.distance).toBeLessThan(found[1]!.distance);
  });

  it("leaves out what is too far away to be worth a click", async () => {
    const found = await similarTopics(member(), topicIds[0]!);
    expect(found.map((row) => row.title)).not.toContain("unrelated");
  });

  it("keeps a closed category closed", async () => {
    const forMember = await similarTopics(member(), topicIds[0]!);
    expect(forMember.map((row) => row.title)).not.toContain("secret twin");

    const forGuest = await similarTopics(guest(), topicIds[0]!);
    expect(forGuest.map((row) => row.title)).not.toContain("secret twin");
  });

  it("says nothing about a topic the worker has not reached", async () => {
    const found = await similarTopics(member(), topicIds[5]!);
    expect(found).toEqual([]);
  });
});

describe("hints for a topic being written", () => {
  it("warns only about what is nearly the same text", async () => {
    const hints = await topicHintsFor(member(), direction(0));
    const titles = hints.duplicates.map((row) => row.title);

    expect(titles).toContain("origin");
    // "related" is close enough to be offered as reading, and nowhere near close enough to
    // interrupt someone with.
    expect(titles).not.toContain("related");
  });

  it("does not warn about a duplicate the author cannot see", async () => {
    const hints = await topicHintsFor(member(), direction(0));
    expect(hints.duplicates.map((row) => row.title)).not.toContain("secret twin");
    expect(hints.tags.map((row) => row.name)).not.toContain("secrets");
  });

  it("narrows the warning to one category when the form is pointed at one", async () => {
    const elsewhere = await topicHintsFor(member(), direction(0), categoryIds[1]);
    expect(elsewhere.duplicates).toEqual([]);
  });

  it("suggests the tags the neighbours actually carry, most used first", async () => {
    const hints = await topicHintsFor(member(), direction(0));
    const names = hints.tags.map((row) => row.name);

    expect(names[0]).toBe("postgres");
    expect(names).toContain("indexes");
    expect(names).not.toContain("cooking");
  });
});
