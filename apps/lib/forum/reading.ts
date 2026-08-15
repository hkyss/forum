import { eq, sql } from "drizzle-orm";
import { db } from "../db";
import { topic, topicReadState } from "../db/schema";
import type { Viewer } from "../permissions";

/**
 * The side effects of reading a topic: the view counter and the "read up to N" marker. Kept
 * apart from the queries on purpose — the page has to render even if the write failed, so
 * errors here are only logged.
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
        // The marker never rolls backwards: opening page one of an old topic must not make it
        // unread again.
        set: {
          lastReadPosition: sql`greatest(${topicReadState.lastReadPosition}, ${lastVisiblePosition})`,
          lastReadAt: new Date()
        }
      });
  } catch (error) {
    console.error("[reading] could not record a topic view", error);
  }
}
