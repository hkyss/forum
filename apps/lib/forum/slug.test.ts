import { describe, expect, it } from "vitest";
import { decodeSlugParam, tagSlug } from "./slug";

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
