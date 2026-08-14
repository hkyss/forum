/**
 * Фоновый воркер. Отдельный процесс рядом с приложением: письма, рассылка
 * уведомлений, push и обслуживание не должны выполняться внутри запроса.
 *
 * Запускается как `npm run worker`; в compose это роль `worker`.
 */
import { PgBoss } from "pg-boss";
import { and, isNotNull, lt } from "drizzle-orm";
import { db, sql as rawSql } from "../lib/db";
import { notification, pushSubscription, actionRate, user } from "../lib/db/schema";
import { env, pushEnabled } from "../lib/env";
import { deliver } from "../lib/mail";
import { evaluateBadges, usersDueForBadgeSweep } from "../lib/badges";
import { fanOutPost } from "../lib/notifications/dispatch";
import { sendDigestTo, usersDueForDigest } from "../lib/notifications/digest";
import {
  ALL_QUEUES,
  QUEUE,
  type AwardBadgesJob,
  type FanOutPostJob,
  type PushNotifyJob,
  type SendEmailJob
} from "../lib/queue";
import { eq } from "drizzle-orm";

const boss = new PgBoss({
  connectionString: env().DATABASE_URL,
  max: 5
});

boss.on("error", (error: unknown) => console.error("[worker] ошибка очереди", error));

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
          // 404 и 410 означают, что подписка мертва — её надо убрать, иначе
          // очередь будет вечно долбиться в несуществующий эндпоинт.
          const status = (error as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) {
            await db.delete(pushSubscription).where(eq(pushSubscription.id, target.id));
          } else {
            console.error("[worker] push не доставлен", error);
          }
        }
      }
    }
  });

  await boss.work<AwardBadgesJob>(QUEUE.awardBadges, { batchSize: 20 }, async (jobs) => {
    for (const job of jobs) {
      const awarded = await evaluateBadges(job.data.userId);
      if (awarded.length) {
        console.log(`[worker] бейджи выданы ${job.data.userId}: ${awarded.join(", ")}`);
      }
    }
  });

  await boss.work(QUEUE.sendDigest, async () => {
    // Кому именно пора, решает настройка участника, а не расписание задачи:
    // ежедневные и еженедельные разбираются одним обходом.
    const due = await usersDueForDigest();
    let sent = 0;

    for (const userId of due) {
      try {
        if (await sendDigestTo(userId)) sent += 1;
      } catch (error) {
        console.error(`[worker] дайджест для ${userId} не собрался`, error);
      }
    }

    console.log(`[worker] дайджест: разобрано ${due.length}, отправлено ${sent}`);
  });

  await boss.work(QUEUE.pruneExpired, async () => {
    // Прочитанные уведомления старше двух месяцев никому не нужны.
    await db
      .delete(notification)
      .where(
        and(
          isNotNull(notification.readAt),
          lt(notification.createdAt, new Date(Date.now() - 60 * 24 * 3600_000))
        )
      );

    // Окна рейт-лимитов протухают за сутки.
    await db
      .delete(actionRate)
      .where(lt(actionRate.windowStartedAt, new Date(Date.now() - 24 * 3600_000)));

    // Мут снимается сам, когда срок вышел.
    await db
      .update(user)
      .set({ mutedUntil: null })
      .where(and(isNotNull(user.mutedUntil), lt(user.mutedUntil, new Date())));

    // Метрика «дней на форуме» растёт сама, поэтому бейджи нужно пересчитывать
    // и без событий — раз в сутки, ограниченным списком.
    for (const userId of await usersDueForBadgeSweep()) {
      await boss.send(QUEUE.awardBadges, { userId });
    }
  });

  await boss.schedule(QUEUE.pruneExpired, "17 4 * * *");
  await boss.schedule(QUEUE.sendDigest, "0 9 * * *");

  console.log("[worker] очереди слушаются:", ALL_QUEUES.join(", "));
}

async function shutdown() {
  console.log("[worker] останавливаюсь");
  await boss.stop({ graceful: true });
  await rawSql.end();
  process.exit(0);
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

main().catch(async (error) => {
  console.error("[worker] не удалось запуститься", error);
  await rawSql.end();
  process.exit(1);
});
