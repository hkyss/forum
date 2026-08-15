import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { bookmark, category, post, topic, user } from "../db/schema";
import { toPlainTextWithCode } from "../markdown";
import { visibleCategoriesCondition, type Viewer } from "../permissions";
import type { WriteResult } from "./write";
import { err } from "../errors";

export type BookmarkItem = {
  postId: string;
  note: string | null;
  createdAt: Date;
  position: number;
  excerpt: string;
  postCreatedAt: Date;
  topicTitle: string;
  topicSlug: string;
  categoryName: string;
  categorySlug: string;
  author: { username: string | null; name: string | null; image: string | null };
};

/**
 * A member's bookmarks. A category may have been closed after a post was marked, so access is
 * checked on read and not only on adding — otherwise a bookmark would turn into a way into a
 * private section.
 */
export async function listBookmarks(viewer: Viewer): Promise<BookmarkItem[]> {
  if (!viewer.user) return [];

  const rows = await db
    .select({
      postId: bookmark.postId,
      note: bookmark.note,
      createdAt: bookmark.createdAt,
      position: post.position,
      // See recentActivity: the window is cut through the source, so it has to be wider than
      // the preview the list shows, or the markup is stripped from an already broken tail.
      excerpt: sql<string>`left(${post.bodyMarkdown}, 600)`,
      postCreatedAt: post.createdAt,
      topicTitle: topic.title,
      topicSlug: topic.slug,
      categoryName: category.name,
      categorySlug: category.slug,
      authorUsername: user.username,
      authorName: user.name,
      authorImage: user.image
    })
    .from(bookmark)
    .innerJoin(post, eq(post.id, bookmark.postId))
    .innerJoin(topic, eq(topic.id, post.topicId))
    .innerJoin(category, eq(category.id, topic.categoryId))
    .leftJoin(user, eq(user.id, post.authorId))
    .where(
      and(
        eq(bookmark.userId, viewer.user.id),
        eq(post.state, "visible"),
        eq(topic.state, "visible"),
        visibleCategoriesCondition(viewer)
      )
    )
    .orderBy(desc(bookmark.createdAt))
    .limit(200);

  return rows.map((row) => ({
    postId: row.postId,
    note: row.note,
    createdAt: row.createdAt,
    position: row.position,
    // Markup must not leak into a preview: code fences and markdown links look like litter in
    // a list. What the code said stays — a bookmark on an answer that is one example would
    // otherwise be a blank line.
    excerpt: toPlainTextWithCode(row.excerpt),
    postCreatedAt: row.postCreatedAt,
    topicTitle: row.topicTitle,
    topicSlug: row.topicSlug,
    categoryName: row.categoryName,
    categorySlug: row.categorySlug,
    author: {
      username: row.authorUsername,
      name: row.authorName,
      image: row.authorImage
    }
  }));
}

/** A note on a bookmark: why the member saved it. Visible to them alone. */
export async function setBookmarkNote(
  viewer: Viewer,
  input: { postId: string; note: string }
): Promise<WriteResult<{ note: string | null }>> {
  if (!viewer.user) return { ok: false, error: err("signInRequired") };

  const note = input.note.trim().slice(0, 300);

  const [row] = await db
    .update(bookmark)
    .set({ note: note || null })
    .where(and(eq(bookmark.userId, viewer.user.id), eq(bookmark.postId, input.postId)))
    .returning({ note: bookmark.note });

  if (!row) return { ok: false, error: err("bookmarkNotFound") };

  return { ok: true, value: { note: row.note } };
}
