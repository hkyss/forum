/**
 * The background worker. A separate process beside the application: mail, notification
 * fan-out, push and maintenance must not run inside a request.
 *
 * Started with `npm run worker`; in compose it is the `worker` role.
 */
import { PgBoss } from "pg-boss";
import { and, isNotNull, lt } from "drizzle-orm";
import { db, sql as rawSql } from "../lib/db";
import { notification, pushSubscription, actionRate, user } from "../lib/db/schema";
import { env, pushEnabled } from "../lib/env";
import { deliver } from "../lib/mail";
import { evaluateBadges, usersDueForBadgeSweep } from "../lib/badges";
import { semanticEnabled } from "../lib/embeddings";
import { embedPendingTopics, embedTopic, pendingEmbeddingCount } from "../lib/embeddings/topics";
import { fanOutPost } from "../lib/notifications/dispatch";
import { sendDigestTo, usersDueForDigest } from "../lib/notifications/digest";
import { runBotPass } from "../lib/bots/pass";
import {
  ALL_QUEUES,
  QUEUE,
  type AwardBadgesJob,
  type EmbedTopicJob,
  type FanOutPostJob,
  type PushNotifyJob,
  type RunBotsJob,
  type SendEmailJob
} from "../lib/queue";
import { eq } from "drizzle-orm";

const boss = new PgBoss({
  connectionString: env().DATABASE_URL,
  max: 5
});

boss.on("error", (error: unknown) => console.error("[worker] queue error", error));

async function main() {
  await boss.start();

  for (const name of ALL_QUEUES) {
    await boss.createQueue(name);
  }

  await boss.work<SendEmailJob>(QUEUE.sendEmail, { batchSize: 5 }, async (jobs) => {
    for (const job of jobs) {
      await deliver(job.data);
    }
  });

  await boss.work<FanOutPostJob>(QUEUE.fanOutPost, { batchSize: 3 }, async (jobs) => {
    for (const job of jobs) {
      await fanOutPost(job.data);
    }
  });

  await boss.work<PushNotifyJob>(QUEUE.notifyPush, { batchSize: 10 }, async (jobs) => {
    if (!pushEnabled()) return;

    const webpush = await import("web-push");
    webpush.default.setVapidDetails(
      env().VAPID_SUBJECT,
      env().VAPID_PUBLIC_KEY as string,
      env().VAPID_PRIVATE_KEY as string
    );

    for (const job of jobs) {
      const targets = await db
        .select()
        .from(pushSubscription)
        .where(eq(pushSubscription.userId, job.data.userId));

      for (const target of targets) {
        try {
          await webpush.default.sendNotification(
            {
              endpoint: target.endpoint,
              keys: { p256dh: target.p256dh, auth: target.auth }
            },
            JSON.stringify({
              title: job.data.title,
              body: job.data.body,
              url: job.data.url
            })
          );
        } catch (error) {
          // 404 and 410 mean the subscription is dead — it has to go, or the queue will
          // hammer a non-existent endpoint forever.
          const status = (error as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) {
            await db.delete(pushSubscription).where(eq(pushSubscription.id, target.id));
          } else {
            console.error("[worker] push not delivered", error);
          }
        }
      }
    }
  });

  await boss.work<AwardBadgesJob>(QUEUE.awardBadges, { batchSize: 20 }, async (jobs) => {
    for (const job of jobs) {
      const awarded = await evaluateBadges(job.data.userId);
      if (awarded.length) {
        console.log(`[worker] badges awarded to ${job.data.userId}: ${awarded.join(", ")}`);
      }
    }
  });

  /**
   * Embedding is the most expensive thing this forum does per topic, so it runs one at a time
   * rather than in a batch: a slow model must not hold a worker slot hostage while mail waits.
   *
   * A job with no topic id is the backfill pass — everything with no vector, or with one from a
   * model that is no longer in use.
   */
  await boss.work<EmbedTopicJob>(QUEUE.embedTopic, { batchSize: 1 }, async (jobs) => {
    if (!semanticEnabled()) return;

    for (const job of jobs) {
      if (job.data.topicId) {
        await embedTopic(job.data.topicId);
        continue;
      }

      const written = await embedPendingTopics();
      const left = await pendingEmbeddingCount();
      if (written) console.log(`[worker] embedded ${written} topics, ${left} left`);

      // Keep going while there is a backlog: a forum that has just switched models has
      // thousands of these, and one pass a day would take months to catch up.
      if (left > 0) await boss.send(QUEUE.embedTopic, {});
    }
  });

  /**
   * The bots that run after the fact. Unlike the ones in the write path they decide nothing
   * about publication — the post is already out — so they only change what exists and tell the
   * moderator what they found.
   *
   * Their own actions raise no further jobs. Bots are deaf to one another by construction, and
   * this is where that holds: nothing here enqueues another pass.
   */
  await boss.work<RunBotsJob>(QUEUE.runBots, { batchSize: 5 }, async (jobs) => {
    for (const job of jobs) {
      try {
        await runBotPass(job.data);
      } catch (error) {
        console.error("[worker] a bot pass did not finish", error);
      }
    }
  });

  await boss.work(QUEUE.sendDigest, async () => {
    // Who is actually due is decided by the member's setting, not by the job schedule: daily
    // and weekly are handled in one pass.
    const due = await usersDueForDigest();
    let sent = 0;

    for (const userId of due) {
      try {
        if (await sendDigestTo(userId)) sent += 1;
      } catch (error) {
        console.error(`[worker] digest for ${userId} did not assemble`, error);
      }
    }

    console.log(`[worker] digest: ${due.length} considered, ${sent} sent`);
  });

  await boss.work(QUEUE.pruneExpired, async () => {
    // Read notifications older than two months are of no use to anyone.
    await db
      .delete(notification)
      .where(
        and(
          isNotNull(notification.readAt),
          lt(notification.createdAt, new Date(Date.now() - 60 * 24 * 3600_000))
        )
      );

    // Rate-limit windows go stale within a day.
    await db
      .delete(actionRate)
      .where(lt(actionRate.windowStartedAt, new Date(Date.now() - 24 * 3600_000)));

    // A mute lifts itself once its deadline passes.
    await db
      .update(user)
      .set({ mutedUntil: null })
      .where(and(isNotNull(user.mutedUntil), lt(user.mutedUntil, new Date())));

    // The "days on the forum" metric grows by itself, so badges have to be recomputed even
    // without events — once a day, over a bounded list.
    for (const userId of await usersDueForBadgeSweep()) {
      await boss.send(QUEUE.awardBadges, { userId });
    }
  });

  await boss.schedule(QUEUE.pruneExpired, "17 4 * * *");
  await boss.schedule(QUEUE.sendDigest, "0 9 * * *");
  // Catches topics whose embed job was lost, and picks up a model change on its own.
  await boss.schedule(QUEUE.embedTopic, "23 3 * * *");

  console.log("[worker] listening on queues:", ALL_QUEUES.join(", "));
}

async function shutdown() {
  console.log("[worker] shutting down");
  await boss.stop({ graceful: true });
  await rawSql.end();
  process.exit(0);
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

main().catch(async (error) => {
  console.error("[worker] failed to start", error);
  await rawSql.end();
  process.exit(1);
});
