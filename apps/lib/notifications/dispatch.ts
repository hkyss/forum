import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { db } from "../db";
import {
  ignoredUser,
  notification,
  notificationPreference,
  post,
  subscription,
  topic,
  unsubscribeToken,
  user,
  type notificationTypeEnum
} from "../db/schema";
import { appUrl } from "../env";
import { sendLetter } from "../mail";
import { toPlainText } from "../markdown";
import { enqueue, QUEUE, type FanOutPostJob } from "../queue";
import { publish } from "../realtime/hub";

type NotificationType = (typeof notificationTypeEnum.enumValues)[number];

/** By default everything goes to the interface; only what is addressed to you goes by mail. */
export const DEFAULT_CHANNELS: Record<
  NotificationType,
  { inApp: boolean; email: boolean; push: boolean }
> = {
  reply: { inApp: true, email: true, push: false },
  quote: { inApp: true, email: true, push: false },
  mention: { inApp: true, email: true, push: true },
  reaction: { inApp: true, email: false, push: false },
  solution: { inApp: true, email: true, push: false },
  private_message: { inApp: true, email: true, push: true },
  watched_topic: { inApp: true, email: false, push: false },
  watched_category: { inApp: true, email: false, push: false },
  moderation: { inApp: true, email: true, push: false },
  badge: { inApp: true, email: false, push: false },
  report_resolved: { inApp: true, email: false, push: false }
};

/**
 * Writing a notification and signalling open tabs at once. One point every notification goes
 * through — which is why the bell cannot fall behind.
 */
async function store(values: typeof notification.$inferInsert): Promise<void> {
  await db.insert(notification).values(values);

  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(notification)
    .where(and(eq(notification.userId, values.userId), isNull(notification.readAt)));

  await publish({ kind: "notification", userId: values.userId, unread: row?.count ?? 0 });
}

async function channelsFor(userId: string, type: NotificationType) {
  const [row] = await db
    .select()
    .from(notificationPreference)
    .where(and(eq(notificationPreference.userId, userId), eq(notificationPreference.type, type)))
    .limit(1);

  return row ?? { ...DEFAULT_CHANNELS[type], userId, type };
}

/** The unsubscribe token is permanent: a link from an old letter has to keep working. */
async function unsubscribeTokenFor(userId: string): Promise<string> {
  const [existing] = await db
    .select({ token: unsubscribeToken.token })
    .from(unsubscribeToken)
    .where(eq(unsubscribeToken.userId, userId))
    .limit(1);

  if (existing) return existing.token;

  const token = crypto.randomUUID().replace(/-/g, "");
  await db.insert(unsubscribeToken).values({ token, userId }).onConflictDoNothing();
  return token;
}

/**
 * Working out one published post: who it is addressed to and over which channels. It runs in
 * the worker, so publishing a reply does not wait for the fan-out.
 */
export async function fanOutPost(job: FanOutPostJob): Promise<void> {
  const [row] = await db
    .select({
      topicId: topic.id,
      topicTitle: topic.title,
      topicSlug: topic.slug,
      categoryId: topic.categoryId,
      position: post.position,
      body: post.bodyMarkdown,
      moderationState: post.moderationState,
      authorName: user.name,
      authorUsername: user.username
    })
    .from(post)
    .innerJoin(topic, eq(topic.id, post.topicId))
    .leftJoin(user, eq(user.id, post.authorId))
    .where(eq(post.id, job.postId))
    .limit(1);

  // A post awaiting review raises no notifications: nobody can see it yet.
  if (!row || row.moderationState !== "approved") return;

  const url = `${appUrl()}/t/${row.topicSlug}#post-${row.position}`;
  const excerpt = toPlainText(row.body).slice(0, 240);

  const recipients = new Map<string, NotificationType>();

  // A mention outranks a subscription: someone both mentioned and subscribed gets one
  // notification, and it is the mention.
  for (const id of job.mentionedUserIds) {
    if (id !== job.authorId) recipients.set(id, "mention");
  }

  const watchers = await db
    .select({ userId: subscription.userId })
    .from(subscription)
    .where(
      and(
        eq(subscription.targetType, "topic"),
        eq(subscription.targetId, job.topicId),
        eq(subscription.level, "watching"),
        ne(subscription.userId, job.authorId)
      )
    );

  const categoryWatchers = await db
    .select({ userId: subscription.userId })
    .from(subscription)
    .where(
      and(
        eq(subscription.targetType, "category"),
        eq(subscription.targetId, row.categoryId),
        eq(subscription.level, "watching"),
        ne(subscription.userId, job.authorId)
      )
    );

  for (const watcher of watchers) {
    if (!recipients.has(watcher.userId)) recipients.set(watcher.userId, "reply");
  }
  for (const watcher of categoryWatchers) {
    if (!recipients.has(watcher.userId)) recipients.set(watcher.userId, "watched_category");
  }

  if (recipients.size === 0) return;

  // An ignore holds here too: whoever placed it receives no notifications from that author.
  const ignoring = await db
    .select({ userId: ignoredUser.userId })
    .from(ignoredUser)
    .where(
      and(
        eq(ignoredUser.ignoredUserId, job.authorId),
        inArray(ignoredUser.userId, [...recipients.keys()])
      )
    );

  for (const row of ignoring) recipients.delete(row.userId);
  if (recipients.size === 0) return;

  const people = await db
    .select({ id: user.id, email: user.email, name: user.name, emailVerified: user.emailVerified })
    .from(user)
    .where(inArray(user.id, [...recipients.keys()]));

  for (const person of people) {
    const type = recipients.get(person.id);
    if (!type) continue;

    const channels = await channelsFor(person.id, type);

    if (channels.inApp) {
      await store({
        userId: person.id,
        actorId: job.authorId,
        type,
        topicId: job.topicId,
        postId: job.postId,
        data: {
          topicTitle: row.topicTitle,
          topicSlug: row.topicSlug,
          position: row.position,
          excerpt,
          actorName: row.authorName,
          actorUsername: row.authorUsername
        }
      });
    }

    if (channels.email && person.emailVerified) {
      const token = await unsubscribeTokenFor(person.id);
      const subject =
        type === "mention"
          ? `${row.authorName} mentioned you: ${row.topicTitle}`
          : `New reply: ${row.topicTitle}`;

      await sendLetter({
        kind: "notification",
        to: person.email,
        subject,
        body: `${row.authorName} wrote in "${row.topicTitle}":\n\n${excerpt}`,
        action: { label: "Open the discussion", url },
        unsubscribeToken: token
      });
    }

    if (channels.push) {
      await enqueue(QUEUE.notifyPush, {
        userId: person.id,
        title: row.topicTitle,
        body: `${row.authorName}: ${excerpt.slice(0, 120)}`,
        url
      });
    }
  }

  await db
    .update(topic)
    .set({ participantsCount: sql`greatest(${topic.participantsCount}, 1)` })
    .where(eq(topic.id, job.topicId));
}

/** A pinpoint notification: a reaction, a solution, a moderator action, a badge. */
export async function notifyOne(input: {
  userId: string;
  actorId?: string | null;
  type: NotificationType;
  topicId?: string | null;
  postId?: string | null;
  conversationId?: string | null;
  data?: Record<string, unknown>;
}): Promise<void> {
  if (input.actorId && input.actorId === input.userId) return;

  const channels = await channelsFor(input.userId, input.type);
  if (!channels.inApp) return;

  await store({
    userId: input.userId,
    actorId: input.actorId ?? null,
    type: input.type,
    topicId: input.topicId ?? null,
    postId: input.postId ?? null,
    conversationId: input.conversationId ?? null,
    data: input.data ?? {}
  });
}
