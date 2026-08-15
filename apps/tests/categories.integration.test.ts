/**
 * The category admin against a real database. What is checked is what the service exists for:
 * never deeper than two levels, rights that stay consistent, a non-empty section that refuses
 * to be deleted, and moderators who can be appointed.
 */
import { eq, inArray, like } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, sql as rawSql } from "../lib/db";
import { category, categoryModerator, moderationAction, post, topic, user } from "../lib/db/schema";
import {
  adminListCategories,
  createCategory,
  deleteCategory,
  getAdminCategory,
  moveCategory,
  setCategoryModerators,
  updateCategory
} from "../lib/admin/categories";
import { getCategoryBySlug, getTopicBySlug } from "../lib/forum/queries";
import { createTopic } from "../lib/forum/write";
import type { CurrentUser } from "../lib/auth/session";
import type { Viewer } from "../lib/permissions";

const RUN = `cat-${Date.now().toString(36)}`;

const ids = { admin: `${RUN}-admin`, member: `${RUN}-member` };
const createdCategoryIds: string[] = [];
const createdTopicIds: string[] = [];

function viewerFor(key: keyof typeof ids, role: "admin" | "member"): Viewer {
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

const admin = () => viewerFor("admin", "admin");

beforeAll(async () => {
  await db.insert(user).values([
    {
      id: ids.admin,
      name: "Тест админ",
      username: `${RUN}-admin`,
      email: `${RUN}-admin@example.com`,
      emailVerified: true,
      role: "admin",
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
});

afterAll(async () => {
  await db
    .delete(post)
    .where(inArray(post.topicId, createdTopicIds.length ? createdTopicIds : [""]));
  if (createdTopicIds.length) {
    await db.delete(topic).where(inArray(topic.id, createdTopicIds));
  }
  await db.delete(categoryModerator).where(inArray(categoryModerator.userId, Object.values(ids)));
  await db.delete(moderationAction).where(inArray(moderationAction.actorId, Object.values(ids)));
  await db.delete(category).where(like(category.slug, `${RUN}%`));
  await db.delete(user).where(inArray(user.id, Object.values(ids)));
  await rawSql.end();
});

describe("creating", () => {
  it("creates a category and writes an audit entry", async () => {
    const result = await createCategory(admin(), {
      name: "Тестовый раздел",
      slug: `${RUN}-root`,
      description: "Для проверки"
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    createdCategoryIds.push(result.value.id);

    const [record] = await db
      .select({ action: moderationAction.action })
      .from(moderationAction)
      .where(eq(moderationAction.targetId, result.value.id));

    expect(record?.action).toBe("category.create");
  });

  it("turns away anyone who is not an admin", async () => {
    const result = await createCategory(viewerFor("member", "member"), {
      name: "Не должно появиться",
      slug: `${RUN}-nope`
    });

    expect(result.ok).toBe(false);
  });

  it("refuses when the address is taken", async () => {
    const result = await createCategory(admin(), {
      name: "Дубль",
      slug: `${RUN}-root`
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.key).toBe("slugTaken");
  });

  it("refuses a name that leaves nothing to make an address from", async () => {
    const result = await createCategory(admin(), { name: "日本語" });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    // Not "the address is taken": nothing holds it, and the admin has to type one instead.
    expect(result.error.key).toBe("slugNeedsLatin");
  });

  // The way out the refusal above points at.
  it("takes an address typed by hand for such a name", async () => {
    const result = await createCategory(admin(), { name: "日本語", slug: `${RUN}-jp` });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Left out of createdCategoryIds on purpose — the tests below reach into it by position.
    // Cleanup goes by the slug prefix and takes this one too.

    const created = await getAdminCategory(result.value.id);
    expect(created?.slug).toBe(`${RUN}-jp`);
  });

  it("refuses when someone who may not read may write", async () => {
    const result = await createCategory(admin(), {
      name: "Противоречивые права",
      slug: `${RUN}-broken`,
      minRoleRead: "moderator",
      minRoleCreateTopic: "member"
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.key).toBe("readRequiredForTopics");
  });
});

describe("nesting", () => {
  it("allows a second level", async () => {
    const child = await createCategory(admin(), {
      name: "Подраздел",
      slug: `${RUN}-child`,
      parentId: createdCategoryIds[0]
    });

    expect(child.ok).toBe(true);
    if (child.ok) createdCategoryIds.push(child.value.id);
  });

  // Without this the only way out of a subcategory is the home page.
  it("gives the subcategory the section it sits in", async () => {
    const child = await getCategoryBySlug(admin(), `${RUN}-child`);
    expect(child?.parent).toEqual({ slug: `${RUN}-root`, name: "Тестовый раздел" });

    const root = await getCategoryBySlug(admin(), `${RUN}-root`);
    expect(root?.parent).toBeNull();
    expect(root?.children.map((item) => item.parent?.slug)).toEqual([`${RUN}-root`]);
  });

  // The trail above a topic is the same trail, so it has to reach the same section.
  it("gives a topic in the subcategory the whole trail", async () => {
    const created = await createTopic(viewerFor("member", "member"), {
      categorySlug: `${RUN}-child`,
      title: "Тема ради хлебных крошек",
      body: "Текст."
    });

    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const [row] = await db.select().from(topic).where(eq(topic.slug, created.value.slug));
    createdTopicIds.push(row.id);

    const detail = await getTopicBySlug(admin(), created.value.slug);
    expect(detail?.category.slug).toBe(`${RUN}-child`);
    expect(detail?.category.parent).toEqual({ slug: `${RUN}-root`, name: "Тестовый раздел" });
  });

  it("keeps a closed section out of the crumbs of a reader who may not open it", async () => {
    const closed = await createCategory(admin(), {
      name: "Закрытый раздел",
      slug: `${RUN}-closed`,
      minRoleRead: "moderator",
      minRoleCreateTopic: "moderator",
      minRoleReply: "moderator"
    });

    expect(closed.ok).toBe(true);
    if (!closed.ok) return;
    createdCategoryIds.push(closed.value.id);

    const inside = await createCategory(admin(), {
      name: "Открытый подраздел",
      slug: `${RUN}-inside-closed`,
      parentId: closed.value.id
    });

    expect(inside.ok).toBe(true);
    if (!inside.ok) return;
    createdCategoryIds.push(inside.value.id);

    const asAdmin = await getCategoryBySlug(admin(), `${RUN}-inside-closed`);
    expect(asAdmin?.parent?.slug).toBe(`${RUN}-closed`);

    const asMember = await getCategoryBySlug(viewerFor("member", "member"), `${RUN}-inside-closed`);
    expect(asMember?.parent).toBeNull();
  });

  it("does not allow a third", async () => {
    const grandchild = await createCategory(admin(), {
      name: "Внук",
      slug: `${RUN}-grandchild`,
      parentId: createdCategoryIds[1]
    });

    expect(grandchild.ok).toBe(false);
    if (grandchild.ok) return;
    expect(grandchild.error.key).toBe("nestingTooDeep");
  });

  it("will not nest a category that has children of its own", async () => {
    const other = await createCategory(admin(), { name: "Сосед", slug: `${RUN}-sibling` });
    expect(other.ok).toBe(true);
    if (!other.ok) return;
    createdCategoryIds.push(other.value.id);

    const result = await updateCategory(admin(), createdCategoryIds[0], {
      name: "Тестовый раздел",
      parentId: other.value.id
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.key).toBe("categoryHasChildrenNesting");
  });

  it("will not make a category its own parent", async () => {
    const result = await updateCategory(admin(), createdCategoryIds[1], {
      name: "Подраздел",
      parentId: createdCategoryIds[1]
    });

    expect(result.ok).toBe(false);
  });
});

describe("deleting", () => {
  it("does not delete a category with children", async () => {
    const result = await deleteCategory(admin(), createdCategoryIds[0]);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.key).toBe("categoryHasChildren");
  });

  it("does not delete a category with topics", async () => {
    const created = await createTopic(viewerFor("member", "member"), {
      categorySlug: `${RUN}-child`,
      title: "Тема мешает удалению",
      body: "Текст."
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const [row] = await db.select().from(topic).where(eq(topic.slug, created.value.slug));
    createdTopicIds.push(row.id);

    const result = await deleteCategory(admin(), createdCategoryIds[1]);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.key).toBe("categoryHasTopics");
  });

  it("deletes an empty one", async () => {
    const empty = await createCategory(admin(), { name: "Пустая", slug: `${RUN}-empty` });
    expect(empty.ok).toBe(true);
    if (!empty.ok) return;

    const result = await deleteCategory(admin(), empty.value.id);
    expect(result.ok).toBe(true);

    const rows = await db.select().from(category).where(eq(category.id, empty.value.id));
    expect(rows).toHaveLength(0);
  });
});

describe("category moderators", () => {
  it("are assigned by name and rewritten as a whole list", async () => {
    const assigned = await setCategoryModerators(admin(), createdCategoryIds[0], [`${RUN}-member`]);

    expect(assigned.ok).toBe(true);
    if (!assigned.ok) return;
    expect(assigned.value.assigned).toEqual([`${RUN}-member`]);

    const rows = await db
      .select()
      .from(categoryModerator)
      .where(eq(categoryModerator.categoryId, createdCategoryIds[0]));
    expect(rows).toHaveLength(1);

    // An empty list removes everyone.
    const cleared = await setCategoryModerators(admin(), createdCategoryIds[0], []);
    expect(cleared.ok).toBe(true);

    const after = await db
      .select()
      .from(categoryModerator)
      .where(eq(categoryModerator.categoryId, createdCategoryIds[0]));
    expect(after).toHaveLength(0);
  });

  it("names the ones that do not exist", async () => {
    const result = await setCategoryModerators(admin(), createdCategoryIds[0], ["нет-такого"]);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(String(result.error.params?.names)).toContain("нет-такого");
  });
});

describe("ordering", () => {
  it("swaps places with a neighbour on the same level", async () => {
    const before = (await adminListCategories())
      .filter((item) => item.slug.startsWith(RUN))
      .map((item) => item.slug);

    expect(before.length).toBeGreaterThan(1);

    const last = (await adminListCategories()).find(
      (item) => item.slug === before[before.length - 1]
    );
    expect(last).toBeDefined();
    if (!last) return;

    const moved = await moveCategory(admin(), last.id, "up");
    expect(moved.ok).toBe(true);

    const after = (await adminListCategories())
      .filter((item) => item.slug.startsWith(RUN))
      .map((item) => item.slug);

    expect(after).not.toEqual(before);
  });
});

describe("category view", () => {
  it("is a list by default", async () => {
    const created = await createCategory(admin(), { name: "По умолчанию", slug: `${RUN}-default` });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    createdCategoryIds.push(created.value.id);

    const item = await getAdminCategory(created.value.id);
    expect(item?.view).toBe("list");
  });

  it("is independent of the mode: gallery and question-and-answer coexist", async () => {
    const created = await createCategory(admin(), {
      name: "Определите по фото",
      slug: `${RUN}-gallery`,
      mode: "qa",
      view: "gallery"
    });

    expect(created.ok).toBe(true);
    if (!created.ok) return;
    createdCategoryIds.push(created.value.id);

    const item = await getAdminCategory(created.value.id);
    expect(item?.view).toBe("gallery");
    expect(item?.mode).toBe("qa");
  });

  it("switches on edit and leaves the mode alone", async () => {
    const target = createdCategoryIds[createdCategoryIds.length - 1];

    const updated = await updateCategory(admin(), target, {
      name: "Определите по фото",
      view: "list"
    });
    expect(updated.ok).toBe(true);

    const item = await getAdminCategory(target);
    expect(item?.view).toBe("list");
    expect(item?.mode).toBe("qa");
  });
});

describe("topic cover", () => {
  it("comes from the first image of the first post", async () => {
    const created = await createTopic(viewerFor("member", "member"), {
      categorySlug: `${RUN}-root`,
      title: "Тема с картинкой",
      body: "Смотрите.\n\n![снимок](/files/attachment/2026-08/probe.png)"
    });

    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const [row] = await db.select().from(topic).where(eq(topic.slug, created.value.slug));
    createdTopicIds.push(row.id);

    expect(row.coverUrl).toBe("/files/attachment/2026-08/probe.png");
  });

  it("is empty for a topic with no images", async () => {
    const created = await createTopic(viewerFor("member", "member"), {
      categorySlug: `${RUN}-root`,
      title: "Тема без картинок",
      body: "Только текст."
    });

    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const [row] = await db.select().from(topic).where(eq(topic.slug, created.value.slug));
    createdTopicIds.push(row.id);

    expect(row.coverUrl).toBeNull();
  });
});
