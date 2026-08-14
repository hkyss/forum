import { PgBoss } from "pg-boss";
import { env } from "../env";

/**
 * Очередь фоновых задач живёт в том же Postgres, что и форум — см. ADR 0001.
 * Веб-процесс только кладёт задачи; забирает их отдельный воркер, поэтому здесь
 * выключены и обслуживание, и расписание.
 */
export const QUEUE = {
  sendEmail: "email.send",
  notifyPush: "push.notify",
  fanOutPost: "post.fanout",
  rebuildCounters: "counters.rebuild",
  awardBadges: "badges.award",
  sendDigest: "digest.send",
  pruneExpired: "maintenance.prune"
} as const;

export type QueueName = (typeof QUEUE)[keyof typeof QUEUE];

export const ALL_QUEUES: QueueName[] = Object.values(QUEUE);

export type SendEmailJob = {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Токен отписки; подставляется в заголовок List-Unsubscribe. */
  unsubscribeToken?: string;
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
  /** Упоминания, вытащенные из markdown при публикации. */
  mentionedUserIds: string[];
  isFirstPost: boolean;
};

export type AwardBadgesJob = { userId: string };

export type JobPayloads = {
  [QUEUE.sendEmail]: SendEmailJob;
  [QUEUE.notifyPush]: PushNotifyJob;
  [QUEUE.fanOutPost]: FanOutPostJob;
  [QUEUE.rebuildCounters]: { scope: "all" | "topic"; topicId?: string };
  [QUEUE.awardBadges]: AwardBadgesJob;
  /** Обход всех, кому пора: частоту решает настройка самого участника. */
  [QUEUE.sendDigest]: Record<string, never>;
  [QUEUE.pruneExpired]: Record<string, never>;
};

const globalForQueue = globalThis as unknown as { __forumBoss?: PgBoss };

/**
 * Создаёт клиент очереди для веб-процесса. Воркер поднимает собственный
 * экземпляр с обслуживанием и расписанием — см. worker/index.ts.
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
    // Очереди создаёт тот, кто первым до них дотянулся: веб-процесс не должен
    // зависеть от того, поднимался ли когда-нибудь воркер.
    await ensureQueues(boss);
    globalForQueue.__forumBoss = boss;
  }
  return globalForQueue.__forumBoss;
}

/**
 * Кладёт задачу в очередь. Никогда не роняет вызывающий код: если очередь
 * недоступна, ошибка попадает в лог, а публикация поста не срывается.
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
    console.error(`[queue] не удалось поставить задачу ${name}`, error);
    return null;
  }
}

/** Очереди в pg-boss v12 должны существовать до первой отправки. */
export async function ensureQueues(boss: PgBoss): Promise<void> {
  for (const name of ALL_QUEUES) {
    await boss.createQueue(name);
  }
}
