/**
 * Registration by approval, against a real database.
 *
 * The gate is worth checking from both sides: someone waiting cannot write, and — the part a
 * boolean would have got wrong — neither can someone who was turned away, since a refusal also
 * ends the waiting.
 */
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, sql as rawSql } from "../lib/db";
import { membershipRequest, moderationAction, notification, user } from "../lib/db/schema";
import { decideMembership, moderationQueue, moderationQueueCount } from "../lib/moderation/actions";
import { canWriteAtAll, membershipOf, silenceReason } from "../lib/permissions";
import type { CurrentUser } from "../lib/auth/session";
import type { Membership, Viewer } from "../lib/permissions";

const RUN = `ms-${Date.now().toString(36)}`;

const ids = {
  waiting: `${RUN}-waiting`,
  refused: `${RUN}-refused`,
  moderator: `${RUN}-moderator`
};

function viewerFor(
  key: keyof typeof ids,
  role: "member" | "moderator" = "member",
  membership: Membership = null
): Viewer {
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
    isTrusted: false
  };

  return { user: person, role, moderatedCategoryIds: [], membership };
}

beforeAll(async () => {
  await db.insert(user).values(
    (Object.keys(ids) as (keyof typeof ids)[]).map((key) => ({
      id: ids[key],
      name: `Test ${key}`,
      username: `${RUN}-${key}`,
      email: `${RUN}-${key}@example.com`,
      emailVerified: true,
      role: key === "moderator" ? ("moderator" as const) : ("member" as const)
    }))
  );

  await db.insert(membershipRequest).values([
    { userId: ids.waiting, note: "I read the forum for a year and would like to answer." },
    { userId: ids.refused, note: null }
  ]);
});

afterAll(async () => {
  await db.delete(notification).where(inArray(notification.userId, Object.values(ids)));
  await db.delete(moderationAction).where(inArray(moderationAction.targetId, Object.values(ids)));
  await db.delete(membershipRequest).where(inArray(membershipRequest.userId, Object.values(ids)));
  await db.delete(user).where(inArray(user.id, Object.values(ids)));
  await rawSql.end();
});

describe("what a request does while it waits", () => {
  it("keeps the applicant from writing and says why", () => {
    const v = viewerFor("waiting", "member", "pending");
    expect(canWriteAtAll(v)).toBe(false);
    expect(silenceReason(v)?.key).toBe("awaitingApproval");
  });

  it("stands in the moderators' queue with what the applicant wrote about themselves", async () => {
    const { requests } = await moderationQueue(viewerFor("moderator", "moderator"));
    const mine = requests.find((item) => item.userId === ids.waiting);

    expect(mine?.username).toBe(`${RUN}-waiting`);
    expect(mine?.note).toContain("would like to answer");
  });

  it("counts towards the badge in the header", async () => {
    const count = await moderationQueueCount(viewerFor("moderator", "moderator"));
    expect(count).toBeGreaterThanOrEqual(2);
    expect(await moderationQueueCount(viewerFor("waiting"))).toBe(0);
  });
});

describe("deciding", () => {
  it("is not for a member to do", async () => {
    const result = await decideMembership(viewerFor("waiting"), {
      userId: ids.waiting,
      approve: true
    });

    expect(result.ok).toBe(false);
    expect(result.ok === false && result.error.key).toBe("approvalsAreModeratorOnly");
  });

  it("lets an approved member in and leaves a trace of who did it", async () => {
    const result = await decideMembership(viewerFor("moderator", "moderator"), {
      userId: ids.waiting,
      approve: true
    });
    expect(result.ok).toBe(true);

    expect(await membershipOf(ids.waiting)).toBeNull();
    expect(canWriteAtAll(viewerFor("waiting", "member", await membershipOf(ids.waiting)))).toBe(
      true
    );

    const [row] = await db
      .select()
      .from(membershipRequest)
      .where(eq(membershipRequest.userId, ids.waiting));
    expect(row.state).toBe("approved");
    expect(row.decidedById).toBe(ids.moderator);
    expect(row.decidedAt).not.toBeNull();

    const trace = await db
      .select()
      .from(moderationAction)
      .where(eq(moderationAction.targetId, ids.waiting));
    expect(trace.map((item) => item.action)).toEqual(["membership.approve"]);
  });

  it("keeps writing closed for whoever was turned away", async () => {
    const result = await decideMembership(viewerFor("moderator", "moderator"), {
      userId: ids.refused,
      approve: false
    });
    expect(result.ok).toBe(true);

    const membership = await membershipOf(ids.refused);
    expect(membership).toBe("rejected");

    const v = viewerFor("refused", "member", membership);
    expect(canWriteAtAll(v)).toBe(false);
    expect(silenceReason(v)?.key).toBe("membershipDeclined");
  });

  it("happens once, however many moderators press the button", async () => {
    const again = await decideMembership(viewerFor("moderator", "moderator"), {
      userId: ids.waiting,
      approve: false
    });

    expect(again.ok).toBe(false);
    expect(again.ok === false && again.error.key).toBe("requestNotFoundOrHandled");

    const trace = await db
      .select()
      .from(moderationAction)
      .where(eq(moderationAction.targetId, ids.waiting));
    expect(trace).toHaveLength(1);
  });
});
