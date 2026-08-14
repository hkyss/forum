import { describe, expect, it } from "vitest";
import { decodeSlugParam, tagSlug } from "./slug";

describe("слаг тега", () => {
  it("оставляет кириллицу как есть", () => {
    expect(tagSlug("Знакомство")).toBe("знакомство");
    expect(tagSlug("Ищу совет")).toBe("ищу-совет");
  });

  it("схлопывает разделители и обрезает края", () => {
    expect(tagSlug("  вопрос — ответ!  ")).toBe("вопрос-ответ");
    expect(tagSlug("---postgres---")).toBe("postgres");
  });

  it("считает длину символами, а не байтами", () => {
    expect(tagSlug("производительность", 10)).toBe("производит");
  });

  it("отдаёт пустую строку, когда буквы и цифры не остались", () => {
    expect(tagSlug("!!!")).toBe("");
  });
});

describe("слаг из адреса", () => {
  it("раскодирует процентную запись", () => {
    expect(decodeSlugParam("%D0%B7%D0%BD%D0%B0%D0%BA%D0%BE%D0%BC%D1%81%D1%82%D0%B2%D0%BE")).toBe(
      "знакомство"
    );
  });

  it("не трогает уже раскодированный сегмент", () => {
    expect(decodeSlugParam("знакомство")).toBe("знакомство");
    expect(decodeSlugParam("postgres")).toBe("postgres");
  });

  it("переживает битую кодировку", () => {
    expect(decodeSlugParam("%D0")).toBe("%D0");
  });
});
