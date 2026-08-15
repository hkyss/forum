/**
 * Invites against a real database. What is checked here is what the feature
 * exists for: a code lets in exactly as many people as it was issued for, even
 * when two of them arrive at the same instant, and refuses everyone else with
 * the reason it actually has.
 */
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, sql as rawSql } from "../lib/db";
import { invite, inviteRedemption, moderationAction, user } from "../lib/db/schema";
import {
  claimInvite,
  createInvite,
  generateInviteCode,
  inviteAllowance,
  listInvites,
  recordRedemption,
  revokeInvite
} from "../lib/invites";
import { invalidateSettings, updateSettings } from "../lib/settings";
import type { CurrentUser } from "../lib/auth/session";
import type { Viewer } from "../lib/permissions";

const RUN = `inv-${Date.now().toString(36)}`;

const ids = {
  admin: `${RUN}-admin`,
  member: `${RUN}-member`,
  other: `${RUN}-other`,
  newcomer: `${RUN}-newcomer`
};

const QUOTA = 2;

function viewerFor(key: keyof typeof ids, role: "admin" | "member"): Viewer {
  const person: CurrentUser = {
    id: ids[key],
    name: `Test ${key}`,
    username: `${RUN}-${key}`,
    email: `${RUN}-${key}@example.com`,
    image: null,
    role,
    locale: "en",
    timezone: "UTC",
    reputation: 0,
    emailVerified: true,
    twoFactorEnabled: false,
    banned: false,
    mutedUntil: null,
    isTrusted: true
  };

  return { user: person, role, moderatedCategoryIds: [], membership: null };
}

const admin = () => viewerFor("admin", "admin");
const member = () => viewerFor("member", "member");

/**
 * Codes made by hand: for states no public call produces on purpose, and for
 * the ones that must not eat a member's quota to exist.
 */
async function seedInvite(
  values: {
    createdById?: string;
    email?: string | null;
    usesLeft?: number;
    expiresAt?: Date | null;
    revokedAt?: Date | null;
  } = {}
): Promise<{ id: string; code: string }> {
  const [row] = await db
    .insert(invite)
    .values({
      code: generateInviteCode(),
      createdById: values.createdById ?? ids.admin,
      email: values.email ?? null,
      usesLeft: values.usesLeft ?? 1,
      expiresAt: values.expiresAt ?? null,
      revokedAt: values.revokedAt ?? null
    })
    .returning({ id: invite.id, code: invite.code });

  return row!;
}

beforeAll(async () => {
  await db.insert(user).values(
    (Object.keys(ids) as (keyof typeof ids)[]).map((key) => ({
      id: ids[key],
      name: `Test ${key}`,
      username: `${RUN}-${key}`,
      email: `${RUN}-${key}@example.com`,
      emailVerified: true,
      role: key === "admin" ? ("admin" as const) : ("member" as const),
      isTrusted: true
    }))
  );

  await updateSettings({ memberInviteQuota: QUOTA, inviteExpiryDays: 14 }, ids.admin);
});

afterAll(async () => {
  await db.delete(inviteRedemption).where(inArray(inviteRedemption.userId, Object.values(ids)));
  await db.delete(invite).where(inArray(invite.createdById, Object.values(ids)));
  await db.delete(moderationAction).where(inArray(moderationAction.actorId, Object.values(ids)));
  await db.delete(user).where(inArray(user.id, Object.values(ids)));

  // The quota lives in forum settings, so a test that changed it puts it back.
  await updateSettings({ memberInviteQuota: 3, inviteExpiryDays: 14 }, null);
  await rawSql.end();
});

describe("issuing", () => {
  it("gives a member a code and counts it against the quota", async () => {
    const before = await inviteAllowance(member());
    expect(before).toEqual({ allowed: true, left: QUOTA });

    const result = await createInvite(member(), {});
    expect(result.ok).toBe(true);

    const after = await inviteAllowance(member());
    expect(after).toEqual({ allowed: true, left: QUOTA - 1 });
  });

  it("stops a member at the quota and lets a spent code free the place", async () => {
    const second = await createInvite(member(), {});
    expect(second.ok).toBe(true);
    if (!second.ok) return;

    const spent = await createInvite(member(), {});
    expect(spent).toEqual({ ok: false, error: { key: "inviteQuotaSpent" } });

    await claimInvite(second.value.code, `${RUN}-guest@example.com`);

    const allowance = await inviteAllowance(member());
    expect(allowance).toEqual({ allowed: true, left: 1 });
  });

  it("ignores the number of uses a member asks for", async () => {
    const result = await createInvite(member(), { uses: 25 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const [row] = await db
      .select({ usesLeft: invite.usesLeft })
      .from(invite)
      .where(eq(invite.id, result.value.id));

    expect(row?.usesLeft).toBe(1);
  });

  it("leaves inviting to the staff when the quota is zero", async () => {
    await updateSettings({ memberInviteQuota: 0 }, ids.admin);

    expect(await inviteAllowance(member())).toEqual({
      allowed: false,
      reason: { key: "invitesAreStaffOnly" }
    });
    expect(await inviteAllowance(admin())).toEqual({ allowed: true, left: null });

    await updateSettings({ memberInviteQuota: QUOTA }, ids.admin);
    invalidateSettings();
  });

  it("gives the staff a multi-use code and writes an audit record", async () => {
    const result = await createInvite(admin(), { uses: 5, expiresInDays: 30 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const [row] = await db
      .select({ usesLeft: invite.usesLeft })
      .from(invite)
      .where(eq(invite.id, result.value.id));
    expect(row?.usesLeft).toBe(5);

    const [record] = await db
      .select({ action: moderationAction.action })
      .from(moderationAction)
      .where(eq(moderationAction.targetId, result.value.id));
    expect(record?.action).toBe("invite.create");
  });

  it("refuses an address that is already on the forum", async () => {
    const result = await createInvite(admin(), { email: `${RUN}-other@example.com` });
    expect(result).toEqual({ ok: false, error: { key: "alreadyMember" } });
  });

  it("refuses a member who has not confirmed their email", async () => {
    const unverified = member();
    unverified.user!.emailVerified = false;

    expect(await inviteAllowance(unverified)).toEqual({
      allowed: false,
      reason: { key: "invitesNeedVerifiedEmail" }
    });
  });
});

describe("claiming", () => {
  it("takes one use and lets the arrival be recorded", async () => {
    const created = await createInvite(admin(), { uses: 2 });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const claim = await claimInvite(created.value.code, `${RUN}-newcomer@example.com`);
    expect(claim.ok).toBe(true);

    await recordRedemption(created.value.code, ids.newcomer);
    // The sign-up endpoint can retry; the same pair must not double the record.
    await recordRedemption(created.value.code, ids.newcomer);

    const arrivals = await db
      .select({ userId: inviteRedemption.userId })
      .from(inviteRedemption)
      .where(eq(inviteRedemption.inviteId, created.value.id));

    expect(arrivals).toEqual([{ userId: ids.newcomer }]);

    const [row] = await db
      .select({ usesLeft: invite.usesLeft })
      .from(invite)
      .where(eq(invite.id, created.value.id));
    expect(row?.usesLeft).toBe(1);
  });

  it("accepts a code however it was retyped", async () => {
    const created = await createInvite(admin(), {});
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const mangled = created.value.code.toLowerCase().replace(/-/g, " ");
    expect((await claimInvite(mangled, `${RUN}-typist@example.com`)).ok).toBe(true);
  });

  it("gives the last use to exactly one of two claims at once", async () => {
    const created = await createInvite(admin(), {});
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const [first, second] = await Promise.all([
      claimInvite(created.value.code, `${RUN}-race-a@example.com`),
      claimInvite(created.value.code, `${RUN}-race-b@example.com`)
    ]);

    expect([first.ok, second.ok].filter(Boolean)).toHaveLength(1);

    const loser = first.ok ? second : first;
    expect(loser.ok).toBe(false);
    if (loser.ok) return;
    expect(loser.error).toEqual({ key: "inviteCodeUsed" });
  });

  it("names the reason it refuses", async () => {
    const expired = await seedInvite({ expiresAt: new Date(Date.now() - 60_000) });
    const revoked = await seedInvite({ revokedAt: new Date() });
    const spent = await seedInvite({ usesLeft: 0 });
    const addressed = await seedInvite({ email: "wanted@example.com" });

    const address = `${RUN}-nobody@example.com`;

    expect(await claimInvite(expired.code, address)).toEqual({
      ok: false,
      error: { key: "inviteCodeExpired" }
    });
    expect(await claimInvite(revoked.code, address)).toEqual({
      ok: false,
      error: { key: "inviteCodeRevoked" }
    });
    expect(await claimInvite(spent.code, address)).toEqual({
      ok: false,
      error: { key: "inviteCodeUsed" }
    });
    expect(await claimInvite(addressed.code, address)).toEqual({
      ok: false,
      error: { key: "inviteCodeOtherEmail" }
    });
    expect(await claimInvite("ZZZZ-ZZZZ-ZZZZ", address)).toEqual({
      ok: false,
      error: { key: "inviteCodeUnknown" }
    });
    expect(await claimInvite("", address)).toEqual({
      ok: false,
      error: { key: "inviteCodeMissing" }
    });
  });

  it("accepts an addressed code from the address it names", async () => {
    const addressed = await seedInvite({ email: "Wanted@Example.com" });

    expect((await claimInvite(addressed.code, "wanted@example.com")).ok).toBe(true);
  });
});

describe("revoking", () => {
  it("lets the author kill their own code and refuses it afterwards", async () => {
    const mine = await seedInvite({ createdById: ids.member });

    expect((await revokeInvite(member(), mine.id)).ok).toBe(true);
    expect(await claimInvite(mine.code, `${RUN}-late@example.com`)).toEqual({
      ok: false,
      error: { key: "inviteCodeRevoked" }
    });

    // Twice is not an error to hide: the second attempt says what happened.
    expect(await revokeInvite(member(), mine.id)).toEqual({
      ok: false,
      error: { key: "inviteAlreadyRevoked" }
    });
  });

  it("keeps someone else's code out of a member's reach", async () => {
    const theirs = await seedInvite({ createdById: ids.other });

    expect(await revokeInvite(member(), theirs.id)).toEqual({
      ok: false,
      error: { key: "inviteNotYours" }
    });
  });

  it("writes an audit record when the admin revokes someone else's", async () => {
    const theirs = await seedInvite({ createdById: ids.member });

    expect((await revokeInvite(admin(), theirs.id)).ok).toBe(true);

    const [record] = await db
      .select({ action: moderationAction.action })
      .from(moderationAction)
      .where(eq(moderationAction.targetId, theirs.id));

    expect(record?.action).toBe("invite.revoke");
  });
});

describe("listing", () => {
  it("shows one member their own codes with the state each is in", async () => {
    const invites = await listInvites({ createdById: ids.member });

    expect(invites.length).toBeGreaterThan(0);
    expect(invites.every((row) => row.createdBy?.id === ids.member)).toBe(true);
    expect(invites.some((row) => row.state === "revoked")).toBe(true);
    expect(invites[0]?.url).toContain("/sign-up?invite=");
  });

  it("shows the admin who came in on a code", async () => {
    const all = await listInvites();
    const withArrival = all.find((row) => row.redeemedBy.length > 0);

    expect(withArrival?.redeemedBy[0]?.id).toBe(ids.newcomer);
  });
});
