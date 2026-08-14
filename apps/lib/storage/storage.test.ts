import { describe, expect, it } from "vitest";
import { buildKey, isSafeKey } from "./index";

describe("ключ объекта", () => {
  it("раскладывается по виду и месяцу", () => {
    const key = buildKey("attachment", "png");

    expect(key).toMatch(/^attachment\/\d{4}-\d{2}\/[a-f0-9]{32}\.png$/);
  });

  it("не переиспользуется", () => {
    const keys = new Set(Array.from({ length: 50 }, () => buildKey("avatar", "webp")));

    expect(keys.size).toBe(50);
  });

  it("не даёт расширению вписать в ключ путь", () => {
    const key = buildKey("attachment", ".../etc/passwd");

    expect(key).not.toContain("/etc/");
    expect(key.split("/")).toHaveLength(3);
    expect(isSafeKey(key)).toBe(true);
  });

  it("приводит расширение к нижнему регистру", () => {
    expect(buildKey("attachment", "PNG")).toMatch(/\.png$/);
    expect(isSafeKey(buildKey("attachment", "PNG"))).toBe(true);
  });
});

describe("проверка ключа перед чтением", () => {
  it("пропускает нормальный ключ", () => {
    expect(isSafeKey("attachment/2026-08/abc123.png")).toBe(true);
    expect(isSafeKey("avatar/2026-01/deadbeef.webp")).toBe(true);
  });

  it("не выпускает за пределы хранилища", () => {
    expect(isSafeKey("../../etc/passwd")).toBe(false);
    expect(isSafeKey("attachment/../../secret")).toBe(false);
    expect(isSafeKey("/etc/passwd")).toBe(false);
    expect(isSafeKey("attachment\\windows\\path")).toBe(false);
  });

  it("отвергает пустое, слишком длинное и с посторонними символами", () => {
    expect(isSafeKey("")).toBe(false);
    expect(isSafeKey("a".repeat(201))).toBe(false);
    expect(isSafeKey("attachment/файл.png")).toBe(false);
    expect(isSafeKey("attachment/a b.png")).toBe(false);
    expect(isSafeKey("attachment/a?b=1")).toBe(false);
  });
});
