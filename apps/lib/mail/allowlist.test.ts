import { describe, expect, it } from "vitest";
import { addressAllowed } from "./allowlist";

describe("addressAllowed", () => {
  it("lets everyone through while the list is empty", () => {
    expect(addressAllowed("anyone@example.com", [])).toBe(true);
  });

  it("keeps to the listed addresses once there is a list", () => {
    const list = ["admin@example.com"];
    expect(addressAllowed("admin@example.com", list)).toBe(true);
    expect(addressAllowed("someone@example.com", list)).toBe(false);
  });

  it("reads an entry that starts with an at sign as a whole domain", () => {
    const list = ["@example.com"];
    expect(addressAllowed("anyone@example.com", list)).toBe(true);
    expect(addressAllowed("anyone@other.com", list)).toBe(false);
    // A domain entry is the domain, not a suffix: a look-alike must not slip in.
    expect(addressAllowed("anyone@notexample.com", list)).toBe(false);
  });

  it("does not care about case or stray spaces on either side", () => {
    expect(addressAllowed("  Admin@Example.com ", [" admin@example.com "])).toBe(true);
    expect(addressAllowed("Someone@Example.COM", ["@EXAMPLE.com"])).toBe(true);
  });

  it("blocks what is not an address at all rather than guessing", () => {
    expect(addressAllowed("not-an-address", ["@example.com"])).toBe(false);
  });
});
