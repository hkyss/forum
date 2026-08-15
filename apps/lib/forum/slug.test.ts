import { describe, expect, it } from "vitest";
import { decodeSlugParam, slugify, tagSlug, topicHash } from "./slug";

describe("category address", () => {
  it("transliterates and lowercases", () => {
    expect(slugify("Знакомство")).toBe("znakomstvo");
    expect(slugify("Общий раздел")).toBe("obschii-razdel");
  });

  it("collapses everything that is neither a letter nor a digit", () => {
    expect(slugify("  Вопрос — ответ!  ")).toBe("vopros-otvet");
  });

  it("counts length after transliteration", () => {
    expect(slugify("Производительность", 10)).toBe("proizvodit");
  });

  it("returns an empty string when the script does not transliterate", () => {
    // Not a fallback address: two such categories would then be asking for the same one, and
    // the second would be refused as a duplicate of something nobody named.
    expect(slugify("日本語")).toBe("");
  });
});

describe("tag slug", () => {
  it("leaves Cyrillic as it is", () => {
    expect(tagSlug("Знакомство")).toBe("знакомство");
    expect(tagSlug("Ищу совет")).toBe("ищу-совет");
  });

  it("collapses separators and trims the edges", () => {
    expect(tagSlug("  вопрос — ответ!  ")).toBe("вопрос-ответ");
    expect(tagSlug("---postgres---")).toBe("postgres");
  });

  it("counts length in characters, not bytes", () => {
    expect(tagSlug("производительность", 10)).toBe("производит");
  });

  it("returns an empty string when no letters or digits survive", () => {
    expect(tagSlug("!!!")).toBe("");
  });
});

describe("topic address", () => {
  const id = "9f3a1c7d-2b4e-4f8a-9c1d-5e6f70819a2b";
  const other = "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d";

  it("is the beginning of the identifier and nothing else", () => {
    expect(topicHash(id)).toBe("9f3a1c7d");
  });

  it("tells two topics apart without asking what they are called", () => {
    expect(topicHash(other)).toBe("1a2b3c4d");
    expect(topicHash(other)).not.toBe(topicHash(id));
  });
});

describe("slug from an address", () => {
  it("decodes percent-encoding", () => {
    expect(decodeSlugParam("%D0%B7%D0%BD%D0%B0%D0%BA%D0%BE%D0%BC%D1%81%D1%82%D0%B2%D0%BE")).toBe(
      "знакомство"
    );
  });

  it("leaves an already decoded segment alone", () => {
    expect(decodeSlugParam("знакомство")).toBe("знакомство");
    expect(decodeSlugParam("postgres")).toBe("postgres");
  });

  it("survives broken encoding", () => {
    expect(decodeSlugParam("%D0")).toBe("%D0");
  });
});
