import { PgBoss } from "pg-boss";
import { env } from "../env";

/**
 * The background job queue lives in the same Postgres as the forum — see ADR 0001. The web
 * process only enqueues jobs; a separate worker takes them, which is why both maintenance and
 * scheduling are switched off here.
 */
export const QUEUE = {
  sendEmail: "email.send",
  notifyPush: "push.notify",
  fanOutPost: "post.fanout",
  rebuildCounters: "counters.rebuild",
  awardBadges: "badges.award",
  sendDigest: "digest.send",
  embedTopic: "topic.embed",
  runBots: "bots.run",
  pruneExpired: "maintenance.prune"
} as const;

export type QueueName = (typeof QUEUE)[keyof typeof QUEUE];

export const ALL_QUEUES: QueueName[] = Object.values(QUEUE);

export type SendEmailJob = {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** The unsubscribe token; goes into the List-Unsubscribe header. */
  unsubscribeToken?: string;
  /**
   * The row in the email log this job settles. Optional: a job queued before the log existed,
   * or one whose line could not be written, still has to be delivered.
   */
  logId?: string;
};

export type PushNotifyJob = {
  userId: string;
  title: string;
  body: string;
  url: string;
};

export type FanOutPostJob = {
  postId: string;
  topicId: string;
  authorId: string;
  /** Mentions pulled out of the markdown at publish time. */
  mentionedUserIds: string[];
  isFirstPost: boolean;
};

export type AwardBadgesJob = { userId: string };

/** Without a topic id it is the backfill pass: whatever has no vector, or a stale one. */
export type EmbedTopicJob = { topicId?: string };

/**
 * A bot pass over something that has already happened. The job carries an identifier and not a
 * subject: what the bots read is gathered in the worker, from the forum as it stands when they
 * run rather than as it stood when the job was queued.
 */
export type RunBotsJob =
  { trigger: "post_published"; postId: string } | { trigger: "report_filed"; reportId: string };

export type JobPayloads = {
  [QUEUE.sendEmail]: SendEmailJob;
  [QUEUE.notifyPush]: PushNotifyJob;
  [QUEUE.fanOutPost]: FanOutPostJob;
  [QUEUE.rebuildCounters]: { scope: "all" | "topic"; topicId?: string };
  [QUEUE.awardBadges]: AwardBadgesJob;
  [QUEUE.embedTopic]: EmbedTopicJob;
  [QUEUE.runBots]: RunBotsJob;
  /** A pass over everyone who is due: the frequency comes from each member's own setting. */
  [QUEUE.sendDigest]: Record<string, never>;
  [QUEUE.pruneExpired]: Record<string, never>;
};

const globalForQueue = globalThis as unknown as { __forumBoss?: PgBoss };

/**
 * Creates the queue client for the web process. The worker brings up its own instance with
 * maintenance and scheduling — see worker/index.ts.
 */
export async function getBoss(): Promise<PgBoss> {
  if (!globalForQueue.__forumBoss) {
    const boss = new PgBoss({
      connectionString: env().DATABASE_URL,
      supervise: false,
      schedule: false,
      max: 3
    });
    boss.on("error", (error: unknown) => console.error("[queue]", error));
    await boss.start();
    // Whoever reaches them first creates the queues: the web process must not depend on
    // whether a worker has ever been up.
    await ensureQueues(boss);
    globalForQueue.__forumBoss = boss;
  }
  return globalForQueue.__forumBoss;
}

/**
 * Puts a job on the queue. It never brings down its caller: if the queue is unavailable the
 * error goes to the log and publishing a post is not derailed.
 */
export async function enqueue<N extends QueueName>(
  name: N,
  data: JobPayloads[N],
  options?: Parameters<PgBoss["send"]>[2]
): Promise<string | null> {
  try {
    const boss = await getBoss();
    return await boss.send(name, data as object, options ?? {});
  } catch (error) {
    console.error(`[queue] could not enqueue job ${name}`, error);
    return null;
  }
}

/** Queues in pg-boss v12 have to exist before the first send. */
export async function ensureQueues(boss: PgBoss): Promise<void> {
  for (const name of ALL_QUEUES) {
    await boss.createQueue(name);
  }
}
