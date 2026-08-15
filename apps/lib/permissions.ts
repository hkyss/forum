import { and, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import { cache } from "react";
import { getCurrentUser, type CurrentUser } from "./auth/session";
import { db } from "./db";
import { category, categoryModerator, ROLE_RANK, type Role } from "./db/schema";
import { err, type ForumError } from "./errors";

/**
 * Everything worth knowing about who is looking: the member themselves and the list of
 * categories they moderate. Assembled once per request — after that decisions are made without
 * going back to the database. See ADR 0003.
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

  // A banned member sees the forum as a guest and can do nothing.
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

/** A category moderator counts as a moderator only inside their own category. */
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
 * Three states in which a member cannot write at all, whatever the category: they are a
 * guest, they have not confirmed their email, they are muted.
 */
export function canWriteAtAll(viewer: Viewer): boolean {
  const user = viewer.user;
  if (!user || viewer.role === "guest") return false;
  if (!user.emailVerified) return false;
  if (user.mutedUntil && user.mutedUntil.getTime() > Date.now()) return false;
  return true;
}

export function silenceReason(viewer: Viewer): ForumError | null {
  const user = viewer.user;
  if (!user) return err("signInToWrite");
  if (user.banned) return err("accessClosed");
  if (!user.emailVerified) return err("confirmEmailToWrite");
  if (user.mutedUntil && user.mutedUntil.getTime() > Date.now()) {
    // Formatted here rather than in the catalogue: a date needs the reader's zone, and this
    // runs where there is none.
    return err("mutedUntil", {
      until: user.mutedUntil.toISOString().slice(0, 16).replace("T", " ")
    });
  }
  return null;
}

type OwnedContent = { authorId: string | null; createdAt: Date };

/** An author edits their own indefinitely; a moderator edits anything in their category. */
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

/** A solution is marked by the topic's author or a moderator — and only in a qa category. */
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
 * The category-visibility condition for lists. It returns SQL rather than an array of ids:
 * filtering has to happen in the same query as the data, or pagination lies.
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

/** The roles a given role covers: a member sees guest content and their own. */
export function rolesUpTo(role: Role): Role[] {
  const rank = ROLE_RANK[role];
  return (Object.keys(ROLE_RANK) as Role[]).filter((candidate) => ROLE_RANK[candidate] <= rank);
}

/** Categories readable by the viewer. Used where an SQL condition is awkward. */
export async function readableCategoryIds(viewer: Viewer): Promise<string[]> {
  const rows = await db
    .select({ id: category.id })
    .from(category)
    .where(and(visibleCategoriesCondition(viewer)));
  return rows.map((row) => row.id);
}
