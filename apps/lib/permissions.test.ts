import { describe, expect, it } from "vitest";
import type { CurrentUser } from "./auth/session";
import {
  atLeast,
  canCreateTopic,
  canEditPost,
  canMarkSolution,
  canReadForum,
  canReply,
  canWriteAtAll,
  GUEST,
  isModeratorOf,
  rolesUpTo,
  silenceReason,
  type Membership,
  type Viewer
} from "./permissions";
import type { Role } from "./db/schema";

function member(overrides: Partial<CurrentUser> = {}): CurrentUser {
  return {
    id: "u1",
    name: "Ivan",
    username: "ivan",
    email: "ivan@example.com",
    image: null,
    role: "member",
    locale: "en",
    timezone: "UTC",
    reputation: 0,
    emailVerified: true,
    twoFactorEnabled: false,
    banned: false,
    mutedUntil: null,
    isTrusted: true,
    ...overrides
  };
}

function viewer(
  role: Role,
  overrides: Partial<CurrentUser> = {},
  moderated: string[] = [],
  membership: Membership = null
): Viewer {
  return {
    user: member({ role, ...overrides }),
    role,
    moderatedCategoryIds: moderated,
    membership
  };
}

const openCategory = {
  id: "c1",
  minRoleRead: "guest" as Role,
  minRoleCreateTopic: "member" as Role,
  minRoleReply: "member" as Role,
  isArchived: false
};

const staffCategory = {
  id: "c2",
  minRoleRead: "moderator" as Role,
  minRoleCreateTopic: "moderator" as Role,
  minRoleReply: "moderator" as Role,
  isArchived: false
};

describe("role ranks", () => {
  it("compares roles in order", () => {
    expect(atLeast("admin", "moderator")).toBe(true);
    expect(atLeast("member", "moderator")).toBe(false);
    expect(atLeast("member", "member")).toBe(true);
  });

  it("a role covers itself and everything below it", () => {
    expect(rolesUpTo("member")).toEqual(["guest", "member"]);
    expect(rolesUpTo("guest")).toEqual(["guest"]);
  });
});

describe("who may write at all", () => {
  it("a guest may not", () => {
    expect(canWriteAtAll(GUEST)).toBe(false);
    expect(silenceReason(GUEST)?.key).toBe("signInToWrite");
  });

  it("a member without a confirmed email may not", () => {
    const v = viewer("member", { emailVerified: false });
    expect(canWriteAtAll(v)).toBe(false);
    expect(silenceReason(v)?.key).toBe("confirmEmailToWrite");
  });

  it("a member whose membership is still in the queue may not", () => {
    const v = viewer("member", {}, [], "pending");
    expect(canWriteAtAll(v)).toBe(false);
    expect(silenceReason(v)?.key).toBe("awaitingApproval");
  });

  it("a member who was turned away may not, and is told so rather than left waiting", () => {
    const v = viewer("member", {}, [], "rejected");
    expect(canWriteAtAll(v)).toBe(false);
    expect(silenceReason(v)?.key).toBe("membershipDeclined");
  });

  it("names the confirmation first: it is the half the applicant can finish alone", () => {
    const v = viewer("member", { emailVerified: false }, [], "pending");
    expect(silenceReason(v)?.key).toBe("confirmEmailToWrite");
  });

  it("a muted member may not until the deadline passes", () => {
    const muted = viewer("member", { mutedUntil: new Date(Date.now() + 3600_000) });
    expect(canWriteAtAll(muted)).toBe(false);

    const expired = viewer("member", { mutedUntil: new Date(Date.now() - 3600_000) });
    expect(canWriteAtAll(expired)).toBe(true);
    expect(silenceReason(expired)).toBeNull();
  });
});

describe("a forum closed to guests", () => {
  const open = { membersOnly: false };
  const closed = { membersOnly: true };

  it("lets everyone in while it is open", () => {
    expect(canReadForum(GUEST, open)).toBe(true);
    expect(canReadForum(viewer("member"), open)).toBe(true);
  });

  it("turns a guest away from all of it, not from the home page alone", () => {
    expect(canReadForum(GUEST, closed)).toBe(false);
  });

  it("keeps its members inside", () => {
    expect(canReadForum(viewer("member"), closed)).toBe(true);
    expect(canReadForum(viewer("member", {}, [], "pending"), closed)).toBe(true);
  });

  it("counts a banned member as a guest, as every other gate does", () => {
    const banned: Viewer = {
      user: member({ banned: true }),
      role: "guest",
      moderatedCategoryIds: [],
      membership: null
    };
    expect(canReadForum(banned, closed)).toBe(false);
  });
});

describe("rights on a category", () => {
  it("a member starts topics in an open category and not in a closed one", () => {
    const v = viewer("member");
    expect(canCreateTopic(v, openCategory)).toBe(true);
    expect(canCreateTopic(v, staffCategory)).toBe(false);
  });

  it("a moderator of one category has rights only inside it", () => {
    const v = viewer("member", {}, ["c2"]);

    expect(isModeratorOf(v, "c2")).toBe(true);
    expect(isModeratorOf(v, "c1")).toBe(false);
    expect(canCreateTopic(v, staffCategory)).toBe(true);
  });

  it("only a moderator replies in a locked topic", () => {
    const locked = { isLocked: true };

    expect(canReply(viewer("member"), openCategory, locked)).toBe(false);
    expect(canReply(viewer("moderator"), openCategory, locked)).toBe(true);
    expect(canReply(viewer("member"), openCategory, { isLocked: false })).toBe(true);
  });

  it("not even moderators reply in an archived category", () => {
    const archived = { ...openCategory, isArchived: true };
    expect(canReply(viewer("moderator"), archived, { isLocked: false })).toBe(false);
  });
});

describe("editing posts", () => {
  const own = { authorId: "u1", createdAt: new Date() };
  const other = { authorId: "u2", createdAt: new Date() };

  it("an author edits their own and not somebody else's", () => {
    const v = viewer("member");
    expect(canEditPost(v, own, "c1")).toBe(true);
    expect(canEditPost(v, other, "c1")).toBe(false);
  });

  it("a moderator edits others' posts in their own category", () => {
    const v = viewer("member", {}, ["c1"]);
    expect(canEditPost(v, other, "c1")).toBe(true);
    expect(canEditPost(v, other, "c9")).toBe(false);
  });

  it("a muted author does not edit even their own", () => {
    const v = viewer("member", { mutedUntil: new Date(Date.now() + 3600_000) });
    expect(canEditPost(v, own, "c1")).toBe(false);
  });
});

describe("marking a solution", () => {
  const topic = { authorId: "u1", categoryId: "c1" };

  it("works only in question-and-answer categories", () => {
    expect(canMarkSolution(viewer("member"), topic, "qa")).toBe(true);
    expect(canMarkSolution(viewer("member"), topic, "discussion")).toBe(false);
  });

  it("only a moderator marks somebody else's topic solved", () => {
    const stranger = { ...viewer("member"), user: member({ id: "u9" }) };
    expect(canMarkSolution(stranger, topic, "qa")).toBe(false);
    expect(canMarkSolution(viewer("moderator"), topic, "qa")).toBe(true);
  });
});
