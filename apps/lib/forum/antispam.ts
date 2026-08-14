import { sql } from "drizzle-orm";
import { db } from "../db";
import { actionRate, bannedWord } from "../db/schema";
import { getSettings } from "../settings";
import type { Viewer } from "../permissions";

export type SpamVerdict =
  { allowed: true; needsReview: boolean } | { allowed: false; reason: string };

/**
 * Счётчик в скользящем окне. Живёт в Postgres, а не в памяти процесса —
 * иначе перезапуск приложения обнуляет все лимиты (см. ADR 0001).
 */
export async function consumeRate(
  key: string,
  limit: number,
  windowSeconds: number
): Promise<boolean> {
  const [row] = await db
    .insert(actionRate)
    .values({ key, count: 1, windowStartedAt: new Date() })
    .onConflictDoUpdate({
      target: actionRate.key,
      set: {
        count: sql`case
          when ${actionRate.windowStartedAt} < now() - ${sql.raw(`interval '${windowSeconds} seconds'`)}
          then 1
          else ${actionRate.count} + 1
        end`,
        windowStartedAt: sql`case
          when ${actionRate.windowStartedAt} < now() - ${sql.raw(`interval '${windowSeconds} seconds'`)}
          then now()
          else ${actionRate.windowStartedAt}
        end`
      }
    })
    .returning({ count: actionRate.count });

  return (row?.count ?? 1) <= limit;
}

const LINK_PATTERN = /https?:\/\/|www\./i;

/**
 * Единственная проверка публикуемого текста. Возвращает не «спам/не спам», а
 * что с ним делать: пропустить, отправить на разбор или отклонить.
 */
export async function screenContent(viewer: Viewer, body: string): Promise<SpamVerdict> {
  const settings = await getSettings();
  const user = viewer.user;

  if (!user) return { allowed: false, reason: "Требуется вход" };

  if (body.trim().length < settings.minPostLength) {
    return { allowed: false, reason: "Сообщение слишком короткое" };
  }

  if (body.length > settings.maxPostLength) {
    return { allowed: false, reason: "Сообщение слишком длинное" };
  }

  const withinRate = await consumeRate(`post:${user.id}`, settings.postsPerHour, 3600);
  if (!withinRate) {
    return { allowed: false, reason: "Слишком много сообщений за час. Сделайте паузу." };
  }

  const trusted = user.isTrusted || viewer.role === "moderator" || viewer.role === "admin";

  if (!trusted && settings.blockLinksForNewMembers && LINK_PATTERN.test(body)) {
    return {
      allowed: false,
      reason: "Новым участникам пока нельзя публиковать ссылки"
    };
  }

  const words = await db.select().from(bannedWord);
  for (const word of words) {
    const hit = word.isRegex
      ? safeRegexTest(word.pattern, body)
      : body.toLowerCase().includes(word.pattern.toLowerCase());

    if (!hit) continue;
    if (word.action === "block") {
      return { allowed: false, reason: "Сообщение содержит запрещённые слова" };
    }
    return { allowed: true, needsReview: true };
  }

  const needsReview = !trusted && settings.premoderateFirstPost;
  return { allowed: true, needsReview };
}

/** Регулярка приходит от админа, поэтому кривой шаблон не должен ронять форум. */
function safeRegexTest(pattern: string, value: string): boolean {
  try {
    return new RegExp(pattern, "iu").test(value);
  } catch {
    return false;
  }
}
