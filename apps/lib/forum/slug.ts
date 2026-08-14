import { eq } from "drizzle-orm";
import { db } from "../db";
import { transliterate } from "../auth/username";
import { topic } from "../db/schema";

/** Слаг темы: транслитерация заголовка плюс короткий суффикс от идентификатора. */
export function slugify(value: string, maxLength = 60): string {
  const base = transliterate(value)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/-+$/g, "");

  return base || "topic";
}

/**
 * Слаг тега алфавит не меняет: форум русскоязычный, и «знакомство» в адресе
 * читается лучше, чем «znakomstvo». Транслитерация остаётся у тем и имён
 * участников — их ссылки чаще уезжают в чужие системы.
 */
export function tagSlug(value: string, maxLength = 40): string {
  const base = value
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");

  return [...base].slice(0, maxLength).join("").replace(/-+$/g, "");
}

/**
 * Сегмент адреса приходит в процентной кодировке — «знакомство» превращается
 * в «%D0%B7…», и без раскодирования такой слаг не найдётся в базе.
 */
export function decodeSlugParam(value: string): string {
  try {
    return decodeURIComponent(value).normalize("NFC");
  } catch {
    return value;
  }
}

/**
 * Слаг темы уникален глобально: так постоянная ссылка переживает перенос темы
 * в другую категорию, что модератор делает регулярно.
 */
export async function uniqueTopicSlug(title: string): Promise<string> {
  const base = slugify(title);

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate = attempt === 0 ? base : `${base}-${Math.random().toString(36).slice(2, 7)}`;

    const [taken] = await db
      .select({ id: topic.id })
      .from(topic)
      .where(eq(topic.slug, candidate))
      .limit(1);

    if (!taken) return candidate;
  }

  return `${base}-${Date.now().toString(36)}`;
}
