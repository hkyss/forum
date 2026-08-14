import { and, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import { cache } from "react";
import { getCurrentUser, type CurrentUser } from "./auth/session";
import { db } from "./db";
import { category, categoryModerator, ROLE_RANK, type Role } from "./db/schema";

/**
 * Всё, что нужно знать о том, кто смотрит: сам участник и список категорий, где
 * он модератор. Собирается один раз на запрос — дальше решения принимаются без
 * похода в БД. См. ADR 0003.
 */
export type Viewer = {
  user: CurrentUser | null;
  role: Role;
  moderatedCategoryIds: string[];
};

export const GUEST: Viewer = { user: null, role: "guest", moderatedCategoryIds: [] };

export const getViewer = cache(async (): Promise<Viewer> => {
  const user = await getCurrentUser();
  if (!user) return GUEST;

  // Забаненный участник видит форум как гость и не может ничего.
  if (user.banned) return { user, role: "guest", moderatedCategoryIds: [] };

  const moderated =
    user.role === "member"
      ? await db
          .select({ categoryId: categoryModerator.categoryId })
          .from(categoryModerator)
          .where(eq(categoryModerator.userId, user.id))
      : [];

  return {
    user,
    role: user.role,
    moderatedCategoryIds: moderated.map((row) => row.categoryId)
  };
});

export function atLeast(actual: Role, required: Role): boolean {
  return ROLE_RANK[actual] >= ROLE_RANK[required];
}

/** Категорийный модератор считается модератором только внутри своей категории. */
export function isModeratorOf(viewer: Viewer, categoryId: string | null): boolean {
  if (atLeast(viewer.role, "moderator")) return true;
  if (!categoryId) return false;
  return viewer.moderatedCategoryIds.includes(categoryId);
}

export function isAdmin(viewer: Viewer): boolean {
  return viewer.role === "admin";
}

type CategoryAccess = {
  id: string;
  minRoleRead: Role;
  minRoleCreateTopic: Role;
  minRoleReply: Role;
  isArchived: boolean;
};

export function canReadCategory(viewer: Viewer, target: CategoryAccess): boolean {
  if (isModeratorOf(viewer, target.id)) return true;
  return atLeast(viewer.role, target.minRoleRead);
}

export function canCreateTopic(viewer: Viewer, target: CategoryAccess): boolean {
  if (target.isArchived) return isAdmin(viewer);
  if (!canWriteAtAll(viewer)) return false;
  if (isModeratorOf(viewer, target.id)) return true;
  return atLeast(viewer.role, target.minRoleCreateTopic);
}

export function canReply(
  viewer: Viewer,
  target: CategoryAccess,
  topic: { isLocked: boolean }
): boolean {
  if (target.isArchived) return false;
  if (topic.isLocked) return isModeratorOf(viewer, target.id);
  if (!canWriteAtAll(viewer)) return false;
  if (isModeratorOf(viewer, target.id)) return true;
  return atLeast(viewer.role, target.minRoleReply);
}

/**
 * Три состояния, в которых участник не может писать вообще, независимо от
 * категории: он гость, он не подтвердил почту, он в муте.
 */
export function canWriteAtAll(viewer: Viewer): boolean {
  const user = viewer.user;
  if (!user || viewer.role === "guest") return false;
  if (!user.emailVerified) return false;
  if (user.mutedUntil && user.mutedUntil.getTime() > Date.now()) return false;
  return true;
}

export function silenceReason(viewer: Viewer): string | null {
  const user = viewer.user;
  if (!user) return "Войдите, чтобы писать на форуме";
  if (user.banned) return "Доступ к форуму закрыт";
  if (!user.emailVerified) return "Подтвердите адрес почты, чтобы писать";
  if (user.mutedUntil && user.mutedUntil.getTime() > Date.now()) {
    return `Вы не можете писать до ${user.mutedUntil.toLocaleString("ru")}`;
  }
  return null;
}

type OwnedContent = { authorId: string | null; createdAt: Date };

/** Автор правит своё бессрочно; модератор — что угодно в своей категории. */
export function canEditPost(
  viewer: Viewer,
  post: OwnedContent,
  categoryId: string | null
): boolean {
  if (isModeratorOf(viewer, categoryId)) return true;
  if (!canWriteAtAll(viewer)) return false;
  return Boolean(viewer.user && post.authorId === viewer.user.id);
}

export function canDeletePost(
  viewer: Viewer,
  post: OwnedContent,
  categoryId: string | null
): boolean {
  return canEditPost(viewer, post, categoryId);
}

/** Решение отмечает автор темы либо модератор — и только в категории режима qa. */
export function canMarkSolution(
  viewer: Viewer,
  topic: { authorId: string | null; categoryId: string },
  categoryMode: "discussion" | "qa"
): boolean {
  if (categoryMode !== "qa") return false;
  if (isModeratorOf(viewer, topic.categoryId)) return true;
  return Boolean(viewer.user && topic.authorId === viewer.user.id);
}

/**
 * Условие видимости категории для списков. Возвращает SQL, а не массив id:
 * фильтровать надо в том же запросе, что и данные, иначе пагинация врёт.
 */
export function visibleCategoriesCondition(viewer: Viewer): SQL {
  const byRole = sql`${category.minRoleRead} = ANY(${sql.raw(
    `ARRAY[${rolesUpTo(viewer.role)
      .map((role) => `'${role}'`)
      .join(",")}]::role[]`
  )})`;

  if (viewer.moderatedCategoryIds.length === 0) {
    return byRole;
  }

  return or(byRole, inArray(category.id, viewer.moderatedCategoryIds)) as SQL;
}

/** Роли, которые данная роль «покрывает»: участник видит гостевое и своё. */
export function rolesUpTo(role: Role): Role[] {
  const rank = ROLE_RANK[role];
  return (Object.keys(ROLE_RANK) as Role[]).filter((candidate) => ROLE_RANK[candidate] <= rank);
}

/** Категории, доступные на чтение. Используется там, где SQL-условие неудобно. */
export async function readableCategoryIds(viewer: Viewer): Promise<string[]> {
  const rows = await db
    .select({ id: category.id })
    .from(category)
    .where(and(visibleCategoriesCondition(viewer)));
  return rows.map((row) => row.id);
}
