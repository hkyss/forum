import { eq, sql } from "drizzle-orm";
import { after } from "next/server";
import { db } from "../db";
import { topic, topicReadState } from "../db/schema";
import type { Viewer } from "../permissions";

/**
 * The side effects of reading a topic: the view counter and the "read up to N" marker.
 *
 * Neither is part of the page. Nothing rendered reads the view count, and the marker is for
 * the next visit rather than this one — so both are handed to `after`, which runs them once
 * the response has been sent. A reader who opens a topic waits for the posts and for nothing
 * else, where before they waited on two writes as well.
 *
 * Errors are logged and go no further, for the same reason they always did: the page has
 * already been delivered, and there is nobody left to show a failure to.
 */
export function registerTopicView(
  viewer: Viewer,
  topicId: string,
  lastVisiblePosition: number
): void {
  after(async () => {
    // Independent rows, so they are written at once rather than one after the other.
    const writes: Promise<unknown>[] = [
      db
        .update(topic)
        .set({ viewsCount: sql`${topic.viewsCount} + 1` })
        .where(eq(topic.id, topicId))
    ];

    if (viewer.user && lastVisiblePosition > 0) {
      writes.push(
        db
          .insert(topicReadState)
          .values({
            userId: viewer.user.id,
            topicId,
            lastReadPosition: lastVisiblePosition,
            lastReadAt: new Date()
          })
          .onConflictDoUpdate({
            target: [topicReadState.userId, topicReadState.topicId],
            // The marker never rolls backwards: opening page one of an old topic must not
            // make it unread again.
            set: {
              lastReadPosition: sql`greatest(${topicReadState.lastReadPosition}, ${lastVisiblePosition})`,
              lastReadAt: new Date()
            }
          })
      );
    }

    try {
      await Promise.all(writes);
    } catch (error) {
      console.error("[reading] could not record a topic view", error);
    }
  });
}
