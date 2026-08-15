import { eq } from "drizzle-orm";
import { db } from "../db";
import { user } from "../db/schema";

const TRANSLIT: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  ё: "e",
  ж: "zh",
  з: "z",
  и: "i",
  й: "i",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "h",
  ц: "c",
  ч: "ch",
  ш: "sh",
  щ: "sch",
  ъ: "",
  ы: "y",
  ь: "",
  э: "e",
  ю: "yu",
  я: "ya"
};

/** Transliteration is needed both here and in topic slugs — the rules are the same. */
export function transliterate(value: string): string {
  return value
    .toLowerCase()
    .split("")
    .map((char) => TRANSLIT[char] ?? char)
    .join("");
}

/**
 * A member's name in the address bar: Latin letters, digits, a dash and an underscore.
 * Cyrillic is transliterated so that a link to a profile stays readable.
 */
export function normalizeUsername(raw: string): string {
  const base = transliterate(raw.split("@")[0] ?? raw)
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "")
    .slice(0, 30);

  return base.length >= 2 ? base : `user-${Math.random().toString(36).slice(2, 8)}`;
}

/** Adds a numeric suffix while the name is taken. */
export async function uniqueUsername(candidate: string): Promise<string> {
  const base = normalizeUsername(candidate);

  for (let attempt = 0; attempt < 50; attempt += 1) {
    const name = attempt === 0 ? base : `${base}-${attempt + 1}`;
    const taken = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.username, name))
      .limit(1);
    if (taken.length === 0) return name;
  }

  return `${base}-${Date.now().toString(36)}`;
}
