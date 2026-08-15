/**
 * The seam between the two halves of a refusal.
 *
 * The server names a reason and the catalogue words it, which works only while both sides know
 * the same set of names. TypeScript guards one direction — an unlisted key will not compile —
 * and this guards the other, in both languages at once.
 */
import { describe, expect, it } from "vitest";
import en from "../messages/en.json";
import ru from "../messages/ru.json";
import { FORUM_ERROR_KEYS, isForumErrorKey, toForumErrorKey } from "./errors";

const catalogues = { en: en.serverErrors, ru: ru.serverErrors } as Record<
  string,
  Record<string, string>
>;

describe("server error catalogue", () => {
  for (const [locale, table] of Object.entries(catalogues)) {
    it(`words every reason in ${locale}`, () => {
      const missing = FORUM_ERROR_KEYS.filter((key) => !table[key]?.trim());
      expect(missing).toEqual([]);
    });

    it(`carries nothing in ${locale} that the server can no longer name`, () => {
      const orphans = Object.keys(table).filter(
        (key) => !(FORUM_ERROR_KEYS as readonly string[]).includes(key)
      );
      expect(orphans).toEqual([]);
    });
  }

  it("keeps the placeholders of a reason identical across languages", () => {
    const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

    for (const key of FORUM_ERROR_KEYS) {
      expect(placeholders(catalogues.ru[key]), key).toEqual(placeholders(catalogues.en[key]));
    }
  });

  it("tells a reason from a sentence", () => {
    // Sign-up leans on this: a refusal and a message from Better Auth arrive the same way.
    expect(isForumErrorKey("inviteCodeExpired")).toBe(true);
    expect(isForumErrorKey("The invite has expired")).toBe(false);
    expect(isForumErrorKey(undefined)).toBe(false);
  });

  it("turns anything it does not recognise into the generic refusal", () => {
    expect(toForumErrorKey("signInRequired")).toBe("signInRequired");
    expect(toForumErrorKey("something a schema made up")).toBe("invalidData");
    expect(toForumErrorKey(undefined)).toBe("invalidData");
  });
});
