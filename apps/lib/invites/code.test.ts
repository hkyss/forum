import { describe, expect, it } from "vitest";
import { isInviteRefusal, normalizeInviteCode } from "./code";

describe("normalizeInviteCode", () => {
  it("brings a code to one shape whatever it arrived in", () => {
    expect(normalizeInviteCode("abcd efgh jkmn")).toBe("ABCD-EFGH-JKMN");
    expect(normalizeInviteCode("ABCDEFGHJKMN")).toBe("ABCD-EFGH-JKMN");
    expect(normalizeInviteCode("  abcd-efgh-jkmn  ")).toBe("ABCD-EFGH-JKMN");
  });

  it("keeps a half-typed code usable while it is being typed", () => {
    expect(normalizeInviteCode("abc")).toBe("ABC");
    expect(normalizeInviteCode("abcde")).toBe("ABCD-E");
  });

  it("drops everything a code cannot contain", () => {
    expect(normalizeInviteCode("ab/cd_ef*gh")).toBe("ABCD-EFGH");
    expect(normalizeInviteCode("!!!")).toBe("");
  });

  it("does not grow past the length of a code", () => {
    expect(normalizeInviteCode("ABCDEFGHJKMNPQRS")).toBe("ABCD-EFGH-JKMN");
  });
});

describe("isInviteRefusal", () => {
  it("recognises a refusal name and nothing else", () => {
    expect(isInviteRefusal("codeExpired")).toBe(true);
    expect(isInviteRefusal("Invite has expired")).toBe(false);
    expect(isInviteRefusal(undefined)).toBe(false);
  });
});
