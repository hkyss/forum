import { eq } from "drizzle-orm";
import { db } from "../db";
import { transliterate } from "../auth/username";
import { topic } from "../db/schema";

/** How much of the identifier a topic address carries. */
const HASH_LENGTH = 8;

/**
 * A readable address segment: transliterated, lowercase, a dash for everything else. Returns an
 * empty string when nothing survives — a name written in a script transliteration does not know.
 * What to do about that is the caller's: an address invented here would be the same invented
 * address for every such category, and the second one would be refused as a duplicate of
 * something nobody chose.
 * Categories are addressed this way; topics are not (see {@link topicHash}).
 */
export function slugify(value: string, maxLength = 60): string {
  return transliterate(value)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/-+$/g, "");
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
 * A topic address: the beginning of the topic's identifier, and nothing else.
 *
 * The title is deliberately not part of it. An address made of a title has to be made unique
 * against every other title, it says something a topic is free to stop being called, and it is
 * only readable at all in a script that transliterates. A hash promises none of that: it is
 * short, it is settled the moment the topic exists, and it needs no lookup to be sure of.
 */
export function topicHash(id: string): string {
  return id.replace(/-/g, "").slice(0, HASH_LENGTH);
}

/**
 * The address a topic has now, for one it had while addresses were titles. There is nothing in
 * an old address to compute a hash from, so the migration that shortened them kept it, and this
 * is the only thing that reads it.
 */
export async function hashedSlugFor(address: string): Promise<string | null> {
  const [row] = await db
    .select({ slug: topic.slug })
    .from(topic)
    .where(eq(topic.formerSlug, address))
    .limit(1);

  return row?.slug ?? null;
}
