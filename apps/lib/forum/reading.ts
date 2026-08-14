import { eq, sql } from "drizzle-orm";
import { db } from "../db";
import { topic, topicReadState } from "../db/schema";
import type { Viewer } from "../permissions";

/**
 * Побочные эффекты чтения темы: счётчик просмотров и отметка «дочитано до N».
 * Отделены от запросов намеренно — страница обязана отрисоваться, даже если
 * запись не удалась, поэтому ошибки здесь только логируются.
 */
export async function registerTopicView(
  viewer: Viewer,
  topicId: string,
  lastVisiblePosition: number
): Promise<void> {
  try {
    await db
      .update(topic)
      .set({ viewsCount: sql`${topic.viewsCount} + 1` })
      .where(eq(topic.id, topicId));

    if (!viewer.user || lastVisiblePosition <= 0) return;

    await db
      .insert(topicReadState)
      .values({
        userId: viewer.user.id,
        topicId,
        lastReadPosition: lastVisiblePosition,
        lastReadAt: new Date()
      })
      .onConflictDoUpdate({
        target: [topicReadState.userId, topicReadState.topicId],
        // Назад отметка не откатывается: открытие первой страницы старой темы
        // не должно делать её снова непрочитанной.
        set: {
          lastReadPosition: sql`greatest(${topicReadState.lastReadPosition}, ${lastVisiblePosition})`,
          lastReadAt: new Date()
        }
      });
  } catch (error) {
    console.error("[reading] не удалось отметить просмотр темы", error);
  }
}
