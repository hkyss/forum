/**
 * Админка категорий против настоящей базы. Проверяются инварианты, ради которых
 * сервис и существует: глубина не больше двух уровней, согласованность прав,
 * запрет удаления непустого раздела и назначение модераторов.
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

  return { user: person, role, moderatedCategoryIds: [] };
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

describe("создание", () => {
  it("заводит категорию и пишет аудит-запись", async () => {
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

  it("не пускает не-админа", async () => {
    const result = await createCategory(viewerFor("member", "member"), {
      name: "Не должно появиться",
      slug: `${RUN}-nope`
    });

    expect(result.ok).toBe(false);
  });

  it("отказывает при занятом адресе", async () => {
    const result = await createCategory(admin(), {
      name: "Дубль",
      slug: `${RUN}-root`
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("занят");
  });

  it("отказывает, если писать может тот, кому нельзя читать", async () => {
    const result = await createCategory(admin(), {
      name: "Противоречивые права",
      slug: `${RUN}-broken`,
      minRoleRead: "moderator",
      minRoleCreateTopic: "member"
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("нельзя читать");
  });
});

describe("вложенность", () => {
  it("допускает второй уровень", async () => {
    const child = await createCategory(admin(), {
      name: "Подраздел",
      slug: `${RUN}-child`,
      parentId: createdCategoryIds[0]
    });

    expect(child.ok).toBe(true);
    if (child.ok) createdCategoryIds.push(child.value.id);
  });

  it("не допускает третий", async () => {
    const grandchild = await createCategory(admin(), {
      name: "Внук",
      slug: `${RUN}-grandchild`,
      parentId: createdCategoryIds[1]
    });

    expect(grandchild.ok).toBe(false);
    if (grandchild.ok) return;
    expect(grandchild.error).toContain("двух уровней");
  });

  it("не даёт вложить категорию, у которой есть свои подкатегории", async () => {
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
    expect(result.error).toContain("подкатегории");
  });

  it("не даёт сделать категорию родителем самой себе", async () => {
    const result = await updateCategory(admin(), createdCategoryIds[1], {
      name: "Подраздел",
      parentId: createdCategoryIds[1]
    });

    expect(result.ok).toBe(false);
  });
});

describe("удаление", () => {
  it("не удаляет категорию с подкатегориями", async () => {
    const result = await deleteCategory(admin(), createdCategoryIds[0]);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("подкатегории");
  });

  it("не удаляет категорию с темами", async () => {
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
    expect(result.error).toContain("тем");
  });

  it("удаляет пустую", async () => {
    const empty = await createCategory(admin(), { name: "Пустая", slug: `${RUN}-empty` });
    expect(empty.ok).toBe(true);
    if (!empty.ok) return;

    const result = await deleteCategory(admin(), empty.value.id);
    expect(result.ok).toBe(true);

    const rows = await db.select().from(category).where(eq(category.id, empty.value.id));
    expect(rows).toHaveLength(0);
  });
});

describe("модераторы категории", () => {
  it("назначаются по именам и переписываются списком целиком", async () => {
    const assigned = await setCategoryModerators(admin(), createdCategoryIds[0], [`${RUN}-member`]);

    expect(assigned.ok).toBe(true);
    if (!assigned.ok) return;
    expect(assigned.value.assigned).toEqual([`${RUN}-member`]);

    const rows = await db
      .select()
      .from(categoryModerator)
      .where(eq(categoryModerator.categoryId, createdCategoryIds[0]));
    expect(rows).toHaveLength(1);

    // Пустой список снимает всех.
    const cleared = await setCategoryModerators(admin(), createdCategoryIds[0], []);
    expect(cleared.ok).toBe(true);

    const after = await db
      .select()
      .from(categoryModerator)
      .where(eq(categoryModerator.categoryId, createdCategoryIds[0]));
    expect(after).toHaveLength(0);
  });

  it("называет несуществующих поимённо", async () => {
    const result = await setCategoryModerators(admin(), createdCategoryIds[0], ["нет-такого"]);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("нет-такого");
  });
});

describe("порядок", () => {
  it("меняется местами с соседом того же уровня", async () => {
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

describe("вид категории", () => {
  it("по умолчанию список", async () => {
    const created = await createCategory(admin(), { name: "По умолчанию", slug: `${RUN}-default` });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    createdCategoryIds.push(created.value.id);

    const item = await getAdminCategory(created.value.id);
    expect(item?.view).toBe("list");
  });

  it("не зависит от режима: галерея и вопрос-ответ уживаются", async () => {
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

  it("переключается правкой и не трогает режим", async () => {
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

describe("обложка темы", () => {
  it("берётся из первой картинки первого сообщения", async () => {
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

  it("у темы без картинок пуста", async () => {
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
