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
 * Слаг темы уникален глобально: так постоянная ссылка переживает перенос темы
 * в другую категорию, что модератор делает регулярно.
 */
export async function uniqueTopicSlug(title: string): Promise<string> {
  const base = slugify(title);

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate =
      attempt === 0 ? base : `${base}-${Math.random().toString(36).slice(2, 7)}`;

    const [taken] = await db
      .select({ id: topic.id })
      .from(topic)
      .where(eq(topic.slug, candidate))
      .limit(1);

    if (!taken) return candidate;
  }

  return `${base}-${Date.now().toString(36)}`;
}
