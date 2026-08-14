import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "../db";
import { category, categoryModerator, ROLE_RANK, topic, user, type Role } from "../db/schema";
import { slugify } from "../forum/slug";
import { audit } from "../moderation/audit";
import type { Viewer } from "../permissions";
import type { WriteResult } from "../forum/write";

export type AdminCategory = {
  id: string;
  parentId: string | null;
  slug: string;
  name: string;
  description: string | null;
  color: string | null;
  position: number;
  mode: "discussion" | "qa";
  view: "list" | "gallery";
  minRoleRead: Role;
  minRoleCreateTopic: Role;
  minRoleReply: Role;
  isArchived: boolean;
  topicsCount: number;
  postsCount: number;
  moderators: { userId: string; username: string; name: string }[];
  children: AdminCategory[];
};

export type CategoryInput = {
  name: string;
  slug?: string;
  description?: string;
  color?: string;
  parentId?: string | null;
  mode?: "discussion" | "qa";
  view?: "list" | "gallery";
  minRoleRead?: Role;
  minRoleCreateTopic?: Role;
  minRoleReply?: Role;
  isArchived?: boolean;
};

/** Админ видит все категории, включая закрытые и архивные. */
export async function adminListCategories(): Promise<AdminCategory[]> {
  const rows = await db.select().from(category).orderBy(asc(category.position), asc(category.name));

  const moderators = await db
    .select({
      categoryId: categoryModerator.categoryId,
      userId: user.id,
      username: user.username,
      name: user.name
    })
    .from(categoryModerator)
    .innerJoin(user, eq(user.id, categoryModerator.userId));

  const byCategory = new Map<string, AdminCategory["moderators"]>();
  for (const row of moderators) {
    const list = byCategory.get(row.categoryId) ?? [];
    list.push({ userId: row.userId, username: row.username, name: row.name });
    byCategory.set(row.categoryId, list);
  }

  const byId = new Map<string, AdminCategory>();
  for (const row of rows) {
    byId.set(row.id, {
      id: row.id,
      parentId: row.parentId,
      slug: row.slug,
      name: row.name,
      description: row.description,
      color: row.color,
      position: row.position,
      mode: row.mode,
      view: row.view,
      minRoleRead: row.minRoleRead,
      minRoleCreateTopic: row.minRoleCreateTopic,
      minRoleReply: row.minRoleReply,
      isArchived: row.isArchived,
      topicsCount: row.topicsCount,
      postsCount: row.postsCount,
      moderators: byCategory.get(row.id) ?? [],
      children: []
    });
  }

  const roots: AdminCategory[] = [];
  for (const item of byId.values()) {
    const parent = item.parentId ? byId.get(item.parentId) : undefined;
    if (parent) parent.children.push(item);
    else roots.push(item);
  }

  return roots;
}

export async function getAdminCategory(id: string): Promise<AdminCategory | null> {
  const tree = await adminListCategories();
  for (const root of tree) {
    if (root.id === id) return root;
    const child = root.children.find((item) => item.id === id);
    if (child) return child;
  }
  return null;
}

/**
 * Права на категорию обязаны быть согласованы: тот, кому нельзя читать, не может
 * ни завести тему, ни ответить. Иначе получается раздел, куда пишут вслепую.
 */
function checkRoles(input: {
  minRoleRead: Role;
  minRoleCreateTopic: Role;
  minRoleReply: Role;
}): string | null {
  if (ROLE_RANK[input.minRoleCreateTopic] < ROLE_RANK[input.minRoleRead]) {
    return "Создавать темы не может тот, кому нельзя читать раздел";
  }
  if (ROLE_RANK[input.minRoleReply] < ROLE_RANK[input.minRoleRead]) {
    return "Отвечать не может тот, кому нельзя читать раздел";
  }
  return null;
}

/**
 * Родителем может быть только категория первого уровня: глубина ограничена
 * двумя уровнями намеренно, это позволяет решать доступ без рекурсии (ADR 0002).
 */
async function checkParent(parentId: string | null, selfId?: string): Promise<string | null> {
  if (!parentId) return null;
  if (selfId && parentId === selfId) return "Категория не может быть родителем самой себе";

  const [parent] = await db
    .select({ id: category.id, parentId: category.parentId })
    .from(category)
    .where(eq(category.id, parentId))
    .limit(1);

  if (!parent) return "Родительская категория не найдена";
  if (parent.parentId) return "Глубже двух уровней вложенность не поддерживается";

  if (selfId) {
    const [child] = await db
      .select({ id: category.id })
      .from(category)
      .where(eq(category.parentId, selfId))
      .limit(1);

    if (child) return "У этой категории есть подкатегории — её нельзя вложить в другую";
  }

  return null;
}

async function uniqueSlug(candidate: string, selfId?: string): Promise<string | null> {
  const slug = slugify(candidate, 50);
  if (!slug) return null;

  const [taken] = await db
    .select({ id: category.id })
    .from(category)
    .where(selfId ? and(eq(category.slug, slug), ne(category.id, selfId)) : eq(category.slug, slug))
    .limit(1);

  return taken ? null : slug;
}

export async function createCategory(
  viewer: Viewer,
  input: CategoryInput
): Promise<WriteResult<{ id: string }>> {
  const actor = viewer.user;
  if (!actor || viewer.role !== "admin") {
    return { ok: false, error: "Категориями управляет администратор" };
  }

  const name = input.name.trim();
  if (name.length < 2) return { ok: false, error: "Название слишком короткое" };

  const slug = await uniqueSlug(input.slug?.trim() || name, undefined);
  if (!slug) return { ok: false, error: "Такой адрес уже занят — задайте другой" };

  const roles = {
    minRoleRead: input.minRoleRead ?? "guest",
    minRoleCreateTopic: input.minRoleCreateTopic ?? "member",
    minRoleReply: input.minRoleReply ?? "member"
  };

  const rolesError = checkRoles(roles);
  if (rolesError) return { ok: false, error: rolesError };

  const parentError = await checkParent(input.parentId ?? null);
  if (parentError) return { ok: false, error: parentError };

  // Новая категория встаёт в конец своего уровня.
  const [last] = await db
    .select({ position: category.position })
    .from(category)
    .where(
      input.parentId ? eq(category.parentId, input.parentId) : sql`${category.parentId} is null`
    )
    .orderBy(sql`${category.position} desc`)
    .limit(1);

  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(category)
      .values({
        parentId: input.parentId ?? null,
        slug,
        name,
        description: input.description?.trim() || null,
        color: input.color || null,
        position: (last?.position ?? -1) + 1,
        mode: input.mode ?? "discussion",
        view: input.view ?? "list",
        ...roles
      })
      .returning({ id: category.id });

    await audit(tx, {
      actorId: actor.id,
      action: "category.create",
      targetType: "category",
      targetId: row.id,
      metadata: { name, slug, ...roles }
    });

    return row.id;
  });

  return { ok: true, value: { id } };
}

export async function updateCategory(
  viewer: Viewer,
  id: string,
  input: CategoryInput
): Promise<WriteResult<{ id: string }>> {
  const actor = viewer.user;
  if (!actor || viewer.role !== "admin") {
    return { ok: false, error: "Категориями управляет администратор" };
  }

  const [existing] = await db.select().from(category).where(eq(category.id, id)).limit(1);
  if (!existing) return { ok: false, error: "Категория не найдена" };

  const name = input.name.trim();
  if (name.length < 2) return { ok: false, error: "Название слишком короткое" };

  const slug = await uniqueSlug(input.slug?.trim() || existing.slug, id);
  if (!slug) return { ok: false, error: "Такой адрес уже занят — задайте другой" };

  const roles = {
    minRoleRead: input.minRoleRead ?? existing.minRoleRead,
    minRoleCreateTopic: input.minRoleCreateTopic ?? existing.minRoleCreateTopic,
    minRoleReply: input.minRoleReply ?? existing.minRoleReply
  };

  const rolesError = checkRoles(roles);
  if (rolesError) return { ok: false, error: rolesError };

  const nextParent = input.parentId === undefined ? existing.parentId : input.parentId;
  const parentError = await checkParent(nextParent, id);
  if (parentError) return { ok: false, error: parentError };

  await db.transaction(async (tx) => {
    await tx
      .update(category)
      .set({
        name,
        slug,
        description: input.description?.trim() || null,
        color: input.color || null,
        parentId: nextParent,
        mode: input.mode ?? existing.mode,
        view: input.view ?? existing.view,
        isArchived: input.isArchived ?? existing.isArchived,
        ...roles,
        updatedAt: new Date()
      })
      .where(eq(category.id, id));

    await audit(tx, {
      actorId: actor.id,
      action: "category.update",
      targetType: "category",
      targetId: id,
      metadata: {
        before: {
          name: existing.name,
          slug: existing.slug,
          minRoleRead: existing.minRoleRead,
          minRoleCreateTopic: existing.minRoleCreateTopic,
          minRoleReply: existing.minRoleReply,
          isArchived: existing.isArchived
        },
        after: { name, slug, ...roles, isArchived: input.isArchived ?? existing.isArchived }
      }
    });
  });

  return { ok: true, value: { id } };
}

/** Порядок в списке. Меняется обменом позиций с соседом того же уровня. */
export async function moveCategory(
  viewer: Viewer,
  id: string,
  direction: "up" | "down"
): Promise<WriteResult<null>> {
  const actor = viewer.user;
  if (!actor || viewer.role !== "admin") {
    return { ok: false, error: "Категориями управляет администратор" };
  }

  const [current] = await db.select().from(category).where(eq(category.id, id)).limit(1);
  if (!current) return { ok: false, error: "Категория не найдена" };

  const siblings = await db
    .select({ id: category.id, position: category.position })
    .from(category)
    .where(
      current.parentId ? eq(category.parentId, current.parentId) : sql`${category.parentId} is null`
    )
    .orderBy(asc(category.position), asc(category.name));

  const index = siblings.findIndex((item) => item.id === id);
  const swapWith = direction === "up" ? siblings[index - 1] : siblings[index + 1];
  if (!swapWith) return { ok: true, value: null };

  await db.transaction(async (tx) => {
    // Позиции переставляются по индексу в отсортированном списке: хранившиеся
    // значения могли совпадать, и обмен «как есть» ничего бы не изменил.
    await tx.update(category).set({ position: index }).where(eq(category.id, swapWith.id));
    await tx
      .update(category)
      .set({ position: direction === "up" ? index - 1 : index + 1 })
      .where(eq(category.id, id));
  });

  return { ok: true, value: null };
}

/**
 * Удалять можно только пустую категорию. Внешние ключи это и так запрещают, но
 * отказ на уровне приложения объясняет причину, а не роняет запрос.
 */
export async function deleteCategory(viewer: Viewer, id: string): Promise<WriteResult<null>> {
  const actor = viewer.user;
  if (!actor || viewer.role !== "admin") {
    return { ok: false, error: "Категориями управляет администратор" };
  }

  const [existing] = await db.select().from(category).where(eq(category.id, id)).limit(1);
  if (!existing) return { ok: false, error: "Категория не найдена" };

  const [child] = await db
    .select({ id: category.id })
    .from(category)
    .where(eq(category.parentId, id))
    .limit(1);

  if (child) {
    return { ok: false, error: "Сначала уберите или перенесите подкатегории" };
  }

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(topic)
    .where(eq(topic.categoryId, id));

  if (count > 0) {
    return {
      ok: false,
      error: `В категории ${count} тем. Перенесите их или отправьте категорию в архив.`
    };
  }

  await db.transaction(async (tx) => {
    await tx.delete(category).where(eq(category.id, id));
    await audit(tx, {
      actorId: actor.id,
      action: "category.delete",
      targetType: "category",
      targetId: id,
      metadata: { name: existing.name, slug: existing.slug }
    });
  });

  return { ok: true, value: null };
}

/** Модераторы конкретной категории. Глобальные модераторы сюда не попадают. */
export async function setCategoryModerators(
  viewer: Viewer,
  id: string,
  usernames: string[]
): Promise<WriteResult<{ assigned: string[] }>> {
  const actor = viewer.user;
  if (!actor || viewer.role !== "admin") {
    return { ok: false, error: "Категориями управляет администратор" };
  }

  const wanted = [
    ...new Set(usernames.map((value) => value.trim().replace(/^@/, "").toLowerCase()))
  ].filter(Boolean);

  const people = wanted.length
    ? await db
        .select({ id: user.id, username: user.username, role: user.role })
        .from(user)
        .where(inArray(sql`lower(${user.username})`, wanted))
    : [];

  if (people.length !== wanted.length) {
    const found = new Set(people.map((row) => row.username.toLowerCase()));
    const missing = wanted.filter((name) => !found.has(name));
    return { ok: false, error: `Нет таких участников: ${missing.join(", ")}` };
  }

  await db.transaction(async (tx) => {
    await tx.delete(categoryModerator).where(eq(categoryModerator.categoryId, id));

    if (people.length) {
      await tx
        .insert(categoryModerator)
        .values(people.map((row) => ({ categoryId: id, userId: row.id })));
    }

    await audit(tx, {
      actorId: actor.id,
      action: "category.moderators",
      targetType: "category",
      targetId: id,
      metadata: { moderators: people.map((row) => row.username) }
    });
  });

  return { ok: true, value: { assigned: people.map((row) => row.username) } };
}
