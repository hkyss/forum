import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "../db";
import { notification, user } from "../db/schema";
import type { Viewer } from "../permissions";

export type NotificationItem = {
  id: string;
  type: string;
  readAt: Date | null;
  createdAt: Date;
  topicId: string | null;
  postId: string | null;
  data: Record<string, unknown>;
  actor: { username: string | null; name: string | null; image: string | null };
};

export async function listNotifications(
  viewer: Viewer,
  options: { onlyUnread?: boolean; limit?: number } = {}
): Promise<NotificationItem[]> {
  if (!viewer.user) return [];

  const rows = await db
    .select({
      id: notification.id,
      type: notification.type,
      readAt: notification.readAt,
      createdAt: notification.createdAt,
      topicId: notification.topicId,
      postId: notification.postId,
      data: notification.data,
      actorUsername: user.username,
      actorName: user.name,
      actorImage: user.image
    })
    .from(notification)
    .leftJoin(user, eq(user.id, notification.actorId))
    .where(
      options.onlyUnread
        ? and(eq(notification.userId, viewer.user.id), isNull(notification.readAt))
        : eq(notification.userId, viewer.user.id)
    )
    .orderBy(desc(notification.createdAt))
    .limit(options.limit ?? 50);

  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    readAt: row.readAt,
    createdAt: row.createdAt,
    topicId: row.topicId,
    postId: row.postId,
    data: (row.data ?? {}) as Record<string, unknown>,
    actor: { username: row.actorUsername, name: row.actorName, image: row.actorImage }
  }));
}

export async function unreadCount(viewer: Viewer): Promise<number> {
  if (!viewer.user) return 0;

  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(notification)
    .where(and(eq(notification.userId, viewer.user.id), isNull(notification.readAt)));

  return row?.count ?? 0;
}

export async function markAllRead(viewer: Viewer): Promise<void> {
  if (!viewer.user) return;

  await db
    .update(notification)
    .set({ readAt: new Date() })
    .where(and(eq(notification.userId, viewer.user.id), isNull(notification.readAt)));
}

export async function markRead(viewer: Viewer, id: string): Promise<void> {
  if (!viewer.user) return;

  await db
    .update(notification)
    .set({ readAt: new Date() })
    .where(and(eq(notification.id, id), eq(notification.userId, viewer.user.id)));
}

/** Куда ведёт уведомление. Единственное место, где это решается. */
export function linkFor(item: NotificationItem): string {
  const slug = item.data.topicSlug as string | undefined;
  const position = item.data.position as number | undefined;

  if (slug) {
    return position ? `/t/${slug}#post-${position}` : `/t/${slug}`;
  }

  if (item.type === "private_message") {
    return `/messages`;
  }

  return "/notifications";
}

export const TYPE_LABEL: Record<string, string> = {
  reply: "ответил в теме",
  quote: "процитировал вас",
  mention: "упомянул вас",
  reaction: "отреагировал на сообщение",
  solution: "отметил ваш ответ решением",
  private_message: "написал вам",
  watched_topic: "новое в отслеживаемой теме",
  watched_category: "новая тема в категории",
  moderation: "действие модератора",
  badge: "новый бейдж",
  report_resolved: "жалоба рассмотрена"
};
