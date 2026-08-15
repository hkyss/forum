import { eq } from "drizzle-orm";
import { db } from "../db";
import { transliterate } from "../auth/username";
import { topic } from "../db/schema";

/** A topic slug: a transliterated title plus a short suffix from the identifier. */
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
 * A tag slug does not change alphabet: a tag reads better in the community's own script than
 * transliterated. Transliteration stays with topics and member names — their links travel into
 * other people's systems more often.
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
 * An address segment arrives percent-encoded, and without decoding such a slug will not be
 * found in the database.
 */
export function decodeSlugParam(value: string): string {
  try {
    return decodeURIComponent(value).normalize("NFC");
  } catch {
    return value;
  }
}

/**
 * A topic slug is globally unique: that way a permanent link survives a topic being moved to
 * another category, which moderators do regularly.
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
