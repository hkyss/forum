import { describe, expect, it } from "vitest";
import { buildKey, isSafeKey } from "./index";

describe("object key", () => {
  it("lays out by kind and month", () => {
    const key = buildKey("attachment", "png");

    expect(key).toMatch(/^attachment\/\d{4}-\d{2}\/[a-f0-9]{32}\.png$/);
  });

  it("is never reused", () => {
    const keys = new Set(Array.from({ length: 50 }, () => buildKey("avatar", "webp")));

    expect(keys.size).toBe(50);
  });

  it("stops an extension writing a path into the key", () => {
    const key = buildKey("attachment", ".../etc/passwd");

    expect(key).not.toContain("/etc/");
    expect(key.split("/")).toHaveLength(3);
    expect(isSafeKey(key)).toBe(true);
  });

  it("lower-cases the extension", () => {
    expect(buildKey("attachment", "PNG")).toMatch(/\.png$/);
    expect(isSafeKey(buildKey("attachment", "PNG"))).toBe(true);
  });
});

describe("checking a key before reading", () => {
  it("lets a normal key through", () => {
    expect(isSafeKey("attachment/2026-08/abc123.png")).toBe(true);
    expect(isSafeKey("avatar/2026-01/deadbeef.webp")).toBe(true);
  });

  it("does not let anything out of the store", () => {
    expect(isSafeKey("../../etc/passwd")).toBe(false);
    expect(isSafeKey("attachment/../../secret")).toBe(false);
    expect(isSafeKey("/etc/passwd")).toBe(false);
    expect(isSafeKey("attachment\\windows\\path")).toBe(false);
  });

  it("rejects empty, over-long and foreign-character keys", () => {
    expect(isSafeKey("")).toBe(false);
    expect(isSafeKey("a".repeat(201))).toBe(false);
    expect(isSafeKey("attachment/файл.png")).toBe(false);
    expect(isSafeKey("attachment/a b.png")).toBe(false);
    expect(isSafeKey("attachment/a?b=1")).toBe(false);
  });
});
