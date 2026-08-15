/**
 * Tags against a real database.
 *
 * A tag is an index of what the forum talks about, and it is built out of topics — so it has to
 * end where the reader's rights end. A tag used only inside a closed section may not be named on
 * /tags at all: the name alone tells an outsider what the staff room is discussing, and the count
 * beside it tells them how much. And a tag that is named has to be counted the same way, over the
 * topics this reader can actually open.
 */
import { eq, inArray, like } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, sql as rawSql } from "../lib/db";
import { actionRate, category, categoryModerator, post, tag, topic, user } from "../lib/db/schema";
import { getTagBySlug, listTags } from "../lib/forum/queries";
import { createTopic } from "../lib/forum/write";
import type { CurrentUser } from "../lib/auth/session";
import type { Viewer } from "../lib/permissions";

const RUN = `tag-${Date.now().toString(36)}`;

const ids = { admin: `${RUN}-admin`, member: `${RUN}-member`, mod: `${RUN}-mod` };
const categoryIds = { open: "", closed: "" };
const topicIds: string[] = [];
const slugs = { open: "" };

/** Used in both sections, so the counts have to differ from reader to reader. */
const SHARED = `${RUN}-shared`;
/** Used behind the closed door only. Nobody outside it may learn the word exists. */
const SECRET = `${RUN}-secret`;

function viewerFor(
  key: keyof typeof ids,
  role: "admin" | "member",
  moderated: string[] = []
): Viewer {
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

  return { user: person, role, moderatedCategoryIds: moderated, membership: null };
}

const admin = () => viewerFor("admin", "admin");
const member = () => viewerFor("member", "member");
/** A plain member everywhere except the closed section, which they moderate. */
const sectionMod = () => viewerFor("mod", "member", [categoryIds.closed]);

async function resetRate(userId: string): Promise<void> {
  await db.delete(actionRate).where(eq(actionRate.key, `post:${userId}`));
}

async function makeTopic(
  viewer: Viewer,
  categorySlug: string,
  title: string,
  tagSlugs: string[]
): Promise<string> {
  await resetRate(viewer.user?.id ?? "");
  const created = await createTopic(viewer, {
    categorySlug,
    title,
    body: "The body is beside the point here — the tags are what is being read.",
    tagSlugs
  });
  if (!created.ok) throw new Error(created.error.key);

  const [row] = await db.select().from(topic).where(eq(topic.slug, created.value.slug));
  topicIds.push(row.id);

  return created.value.slug;
}

beforeAll(async () => {
  await db.insert(user).values([
    {
      id: ids.admin,
      name: "Test admin",
      username: `${RUN}-admin`,
      email: `${RUN}-admin@example.com`,
      emailVerified: true,
      role: "admin",
      isTrusted: true
    },
    {
      id: ids.member,
      name: "Test member",
      username: `${RUN}-member`,
      email: `${RUN}-member@example.com`,
      emailVerified: true,
      role: "member",
      isTrusted: true
    },
    {
      id: ids.mod,
      name: "Test section moderator",
      username: `${RUN}-mod`,
      email: `${RUN}-mod@example.com`,
      emailVerified: true,
      role: "member",
      isTrusted: true
    }
  ]);

  const [openCategory] = await db
    .insert(category)
    .values({
      slug: `${RUN}-open`,
      name: "Open section",
      position: 970,
      minRoleRead: "guest",
      minRoleCreateTopic: "member",
      minRoleReply: "member"
    })
    .returning({ id: category.id });

  const [closedCategory] = await db
    .insert(category)
    .values({
      slug: `${RUN}-closed`,
      name: "Staff room",
      position: 971,
      minRoleRead: "moderator",
      minRoleCreateTopic: "moderator",
      minRoleReply: "moderator"
    })
    .returning({ id: category.id });

  categoryIds.open = openCategory.id;
  categoryIds.closed = closedCategory.id;

  await db.insert(categoryModerator).values({ categoryId: categoryIds.closed, userId: ids.mod });

  slugs.open = await makeTopic(member(), `${RUN}-open`, "A topic anyone may read", [SHARED]);
  await makeTopic(admin(), `${RUN}-closed`, "A topic behind the closed door", [SHARED, SECRET]);
});

afterAll(async () => {
  await db.delete(post).where(inArray(post.topicId, topicIds));
  await db.delete(topic).where(inArray(topic.id, topicIds));
  await db.delete(tag).where(like(tag.slug, `${RUN}%`));
  await db.delete(categoryModerator).where(inArray(categoryModerator.userId, Object.values(ids)));
  await db.delete(actionRate).where(like(actionRate.key, `%${RUN}%`));
  await db.delete(category).where(like(category.slug, `${RUN}%`));
  await db.delete(user).where(inArray(user.id, Object.values(ids)));
  await rawSql.end();
});

/** The tags of one run, by slug — the table is shared with whatever else the forum holds. */
async function tagsFor(viewer: Viewer): Promise<Map<string, number>> {
  const rows = await listTags(viewer);
  return new Map(
    rows.filter((row) => row.slug.startsWith(RUN)).map((row) => [row.slug, row.topicsCount])
  );
}

describe("the tag list", () => {
  it("never names a tag that lives only in a section the reader may not open", async () => {
    const seen = await tagsFor(member());

    expect(seen.has(SECRET)).toBe(false);
    expect(seen.has(SHARED)).toBe(true);
  });

  it("counts only the topics the reader can reach", async () => {
    expect((await tagsFor(member())).get(SHARED)).toBe(1);
    expect((await tagsFor(admin())).get(SHARED)).toBe(2);
  });

  // The whole point of computing the count instead of reading the column: the column is right
  // about the forum and wrong about the reader.
  it("does not show the denormalised total", async () => {
    const [row] = await db
      .select({ topicsCount: tag.topicsCount })
      .from(tag)
      .where(eq(tag.slug, SHARED));

    expect(row.topicsCount).toBe(2);
    expect((await tagsFor(member())).get(SHARED)).toBe(1);
  });

  it("shows the closed section's tags to the moderator of that section", async () => {
    const seen = await tagsFor(sectionMod());

    expect(seen.get(SECRET)).toBe(1);
    expect(seen.get(SHARED)).toBe(2);
  });

  it("shows a guest only what is open", async () => {
    const seen = await tagsFor({
      user: null,
      role: "guest",
      moderatedCategoryIds: [],
      membership: null
    });

    expect(seen.has(SECRET)).toBe(false);
    expect(seen.get(SHARED)).toBe(1);
  });
});

describe("a tag by slug", () => {
  it("is nothing to a reader whose every topic under it is closed", async () => {
    expect(await getTagBySlug(member(), SECRET)).toBeNull();
  });

  it("opens for whoever may read the section it is used in", async () => {
    expect((await getTagBySlug(admin(), SECRET))?.topicsCount).toBe(1);
    expect((await getTagBySlug(sectionMod(), SECRET))?.topicsCount).toBe(1);
  });

  it("carries the same count as the list", async () => {
    expect((await getTagBySlug(member(), SHARED))?.topicsCount).toBe(1);
    expect((await getTagBySlug(admin(), SHARED))?.topicsCount).toBe(2);
  });
});

// Runs last: it hides the only topic a member could see, which the assertions above depend on.
describe("moderation", () => {
  it("drops a tag left with nothing but hidden topics", async () => {
    await db.update(topic).set({ state: "hidden" }).where(eq(topic.slug, slugs.open));

    expect((await tagsFor(member())).has(SHARED)).toBe(false);
    expect(await getTagBySlug(member(), SHARED)).toBeNull();

    // A moderator keeps seeing it, hidden topic and all.
    expect((await getTagBySlug(admin(), SHARED))?.topicsCount).toBe(2);
  });
});
