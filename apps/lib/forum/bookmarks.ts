import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { bookmark, category, post, topic, user } from "../db/schema";
import { toPlainText } from "../markdown";
import { visibleCategoriesCondition, type Viewer } from "../permissions";
import type { WriteResult } from "./write";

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
 * Закладки участника. Категория могла стать закрытой уже после того, как пост
 * отметили, поэтому доступ проверяется на чтении, а не только при добавлении —
 * иначе закладка превратилась бы в лазейку в приватный раздел.
 */
export async function listBookmarks(viewer: Viewer): Promise<BookmarkItem[]> {
  if (!viewer.user) return [];

  const rows = await db
    .select({
      postId: bookmark.postId,
      note: bookmark.note,
      createdAt: bookmark.createdAt,
      position: post.position,
      excerpt: sql<string>`left(${post.bodyMarkdown}, 300)`,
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
    // В превью не должно течь оформление: ограждения кода и ссылки markdown
    // в списке выглядят мусором.
    excerpt: toPlainText(row.excerpt),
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

/** Заметка к закладке: зачем участник её сохранил. Видна только ему. */
export async function setBookmarkNote(
  viewer: Viewer,
  input: { postId: string; note: string }
): Promise<WriteResult<{ note: string | null }>> {
  if (!viewer.user) return { ok: false, error: "Требуется вход" };

  const note = input.note.trim().slice(0, 300);

  const [row] = await db
    .update(bookmark)
    .set({ note: note || null })
    .where(and(eq(bookmark.userId, viewer.user.id), eq(bookmark.postId, input.postId)))
    .returning({ note: bookmark.note });

  if (!row) return { ok: false, error: "Закладка не найдена" };

  return { ok: true, value: { note: row.note } };
}
