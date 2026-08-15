import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "../db";
import { category, categoryModerator, ROLE_RANK, topic, user, type Role } from "../db/schema";
import { slugify } from "../forum/slug";
import { audit } from "../moderation/audit";
import type { Viewer } from "../permissions";
import type { WriteResult } from "../forum/write";
import { err, type ForumError } from "../errors";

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

/** An admin sees every category, closed and archived ones included. */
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
 * Rights on a category have to be consistent: someone who may not read can neither start a
 * topic nor reply. Otherwise you get a section people post into blind.
 */
function checkRoles(input: {
  minRoleRead: Role;
  minRoleCreateTopic: Role;
  minRoleReply: Role;
}): ForumError | null {
  if (ROLE_RANK[input.minRoleCreateTopic] < ROLE_RANK[input.minRoleRead]) {
    return err("readRequiredForTopics");
  }
  if (ROLE_RANK[input.minRoleReply] < ROLE_RANK[input.minRoleRead]) {
    return err("readRequiredForReplies");
  }
  return null;
}

/**
 * Only a first-level category can be a parent: the depth is limited to two levels on
 * purpose, which is what lets access be decided without recursion (ADR 0002).
 */
async function checkParent(parentId: string | null, selfId?: string): Promise<ForumError | null> {
  if (!parentId) return null;
  if (selfId && parentId === selfId) return err("categoryOwnParent");

  const [parent] = await db
    .select({ id: category.id, parentId: category.parentId })
    .from(category)
    .where(eq(category.id, parentId))
    .limit(1);

  if (!parent) return err("parentNotFound");
  if (parent.parentId) return err("nestingTooDeep");

  if (selfId) {
    const [child] = await db
      .select({ id: category.id })
      .from(category)
      .where(eq(category.parentId, selfId))
      .limit(1);

    if (child) return err("categoryHasChildrenNesting");
  }

  return null;
}

/**
 * The address of a category: from what the admin typed, or from the name when that field was
 * left empty. It fails in two ways, and they ask different things of the admin — an address
 * someone else already holds has to be replaced, while a name that leaves nothing to transliterate
 * has to be given an address by hand. One refusal for both would send them looking for a
 * duplicate that does not exist.
 */
async function uniqueSlug(candidate: string, selfId?: string): Promise<WriteResult<string>> {
  const slug = slugify(candidate, 50);
  if (!slug) return { ok: false, error: err("slugNeedsLatin") };

  const [taken] = await db
    .select({ id: category.id })
    .from(category)
    .where(selfId ? and(eq(category.slug, slug), ne(category.id, selfId)) : eq(category.slug, slug))
    .limit(1);

  return taken ? { ok: false, error: err("slugTaken") } : { ok: true, value: slug };
}

export async function createCategory(
  viewer: Viewer,
  input: CategoryInput
): Promise<WriteResult<{ id: string }>> {
  const actor = viewer.user;
  if (!actor || viewer.role !== "admin") {
    return { ok: false, error: err("categoriesAreAdminOnly") };
  }

  const name = input.name.trim();
  if (name.length < 2) return { ok: false, error: err("nameTooShort") };

  const address = await uniqueSlug(input.slug?.trim() || name, undefined);
  if (!address.ok) return address;
  const slug = address.value;

  const roles = {
    minRoleRead: input.minRoleRead ?? "guest",
    minRoleCreateTopic: input.minRoleCreateTopic ?? "member",
    minRoleReply: input.minRoleReply ?? "member"
  };

  const rolesError = checkRoles(roles);
  if (rolesError) return { ok: false, error: rolesError };

  const parentError = await checkParent(input.parentId ?? null);
  if (parentError) return { ok: false, error: parentError };

  // A new category goes to the end of its level.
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
    return { ok: false, error: err("categoriesAreAdminOnly") };
  }

  const [existing] = await db.select().from(category).where(eq(category.id, id)).limit(1);
  if (!existing) return { ok: false, error: err("categoryNotFound") };

  const name = input.name.trim();
  if (name.length < 2) return { ok: false, error: err("nameTooShort") };

  const address = await uniqueSlug(input.slug?.trim() || existing.slug, id);
  if (!address.ok) return address;
  const slug = address.value;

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

/** Order in the list. Changed by swapping positions with a neighbour on the same level. */
export async function moveCategory(
  viewer: Viewer,
  id: string,
  direction: "up" | "down"
): Promise<WriteResult<null>> {
  const actor = viewer.user;
  if (!actor || viewer.role !== "admin") {
    return { ok: false, error: err("categoriesAreAdminOnly") };
  }

  const [current] = await db.select().from(category).where(eq(category.id, id)).limit(1);
  if (!current) return { ok: false, error: err("categoryNotFound") };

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
    // Positions are swapped by index in the sorted list: the stored values could have been
    // equal, and swapping them as they are would change nothing.
    await tx.update(category).set({ position: index }).where(eq(category.id, swapWith.id));
    await tx
      .update(category)
      .set({ position: direction === "up" ? index - 1 : index + 1 })
      .where(eq(category.id, id));
  });

  return { ok: true, value: null };
}

/**
 * Only an empty category can be deleted. Foreign keys forbid it anyway, but a refusal at the
 * application level explains why instead of dropping the query.
 */
export async function deleteCategory(viewer: Viewer, id: string): Promise<WriteResult<null>> {
  const actor = viewer.user;
  if (!actor || viewer.role !== "admin") {
    return { ok: false, error: err("categoriesAreAdminOnly") };
  }

  const [existing] = await db.select().from(category).where(eq(category.id, id)).limit(1);
  if (!existing) return { ok: false, error: err("categoryNotFound") };

  const [child] = await db
    .select({ id: category.id })
    .from(category)
    .where(eq(category.parentId, id))
    .limit(1);

  if (child) {
    return { ok: false, error: err("categoryHasChildren") };
  }

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(topic)
    .where(eq(topic.categoryId, id));

  if (count > 0) {
    return { ok: false, error: err("categoryHasTopics", { count }) };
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

/** Moderators of one category. Global moderators do not appear here. */
export async function setCategoryModerators(
  viewer: Viewer,
  id: string,
  usernames: string[]
): Promise<WriteResult<{ assigned: string[] }>> {
  const actor = viewer.user;
  if (!actor || viewer.role !== "admin") {
    return { ok: false, error: err("categoriesAreAdminOnly") };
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
    return { ok: false, error: err("membersNotFound", { names: missing.join(", ") }) };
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
