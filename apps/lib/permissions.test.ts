import { describe, expect, it } from "vitest";
import type { CurrentUser } from "./auth/session";
import {
  atLeast,
  canCreateTopic,
  canEditPost,
  canMarkSolution,
  canReply,
  canWriteAtAll,
  GUEST,
  isModeratorOf,
  rolesUpTo,
  silenceReason,
  type Viewer
} from "./permissions";
import type { Role } from "./db/schema";

function member(overrides: Partial<CurrentUser> = {}): CurrentUser {
  return {
    id: "u1",
    name: "Иван",
    username: "ivan",
    email: "ivan@example.com",
    image: null,
    role: "member",
    locale: "ru",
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
  moderated: string[] = []
): Viewer {
  return {
    user: member({ role, ...overrides }),
    role,
    moderatedCategoryIds: moderated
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

describe("ранги ролей", () => {
  it("сравнивает роли по порядку", () => {
    expect(atLeast("admin", "moderator")).toBe(true);
    expect(atLeast("member", "moderator")).toBe(false);
    expect(atLeast("member", "member")).toBe(true);
  });

  it("роль покрывает себя и всё, что ниже", () => {
    expect(rolesUpTo("member")).toEqual(["guest", "member"]);
    expect(rolesUpTo("guest")).toEqual(["guest"]);
  });
});

describe("кто вообще может писать", () => {
  it("гость не может", () => {
    expect(canWriteAtAll(GUEST)).toBe(false);
    expect(silenceReason(GUEST)).toContain("Войдите");
  });

  it("участник без подтверждённой почты не может", () => {
    const v = viewer("member", { emailVerified: false });
    expect(canWriteAtAll(v)).toBe(false);
    expect(silenceReason(v)).toContain("Подтвердите");
  });

  it("участник в муте не может, пока срок не вышел", () => {
    const muted = viewer("member", { mutedUntil: new Date(Date.now() + 3600_000) });
    expect(canWriteAtAll(muted)).toBe(false);

    const expired = viewer("member", { mutedUntil: new Date(Date.now() - 3600_000) });
    expect(canWriteAtAll(expired)).toBe(true);
    expect(silenceReason(expired)).toBeNull();
  });
});

describe("права на категорию", () => {
  it("участник заводит темы в открытой категории и не заводит в закрытой", () => {
    const v = viewer("member");
    expect(canCreateTopic(v, openCategory)).toBe(true);
    expect(canCreateTopic(v, staffCategory)).toBe(false);
  });

  it("модератор одной категории имеет права только в ней", () => {
    const v = viewer("member", {}, ["c2"]);

    expect(isModeratorOf(v, "c2")).toBe(true);
    expect(isModeratorOf(v, "c1")).toBe(false);
    expect(canCreateTopic(v, staffCategory)).toBe(true);
  });

  it("в закрытую тему отвечает только модератор", () => {
    const locked = { isLocked: true };

    expect(canReply(viewer("member"), openCategory, locked)).toBe(false);
    expect(canReply(viewer("moderator"), openCategory, locked)).toBe(true);
    expect(canReply(viewer("member"), openCategory, { isLocked: false })).toBe(true);
  });

  it("в архивной категории не отвечают даже модераторы", () => {
    const archived = { ...openCategory, isArchived: true };
    expect(canReply(viewer("moderator"), archived, { isLocked: false })).toBe(false);
  });
});

describe("правка сообщений", () => {
  const own = { authorId: "u1", createdAt: new Date() };
  const other = { authorId: "u2", createdAt: new Date() };

  it("автор правит своё, чужое — нет", () => {
    const v = viewer("member");
    expect(canEditPost(v, own, "c1")).toBe(true);
    expect(canEditPost(v, other, "c1")).toBe(false);
  });

  it("модератор правит чужое в своей категории", () => {
    const v = viewer("member", {}, ["c1"]);
    expect(canEditPost(v, other, "c1")).toBe(true);
    expect(canEditPost(v, other, "c9")).toBe(false);
  });

  it("замученный автор не правит даже своё", () => {
    const v = viewer("member", { mutedUntil: new Date(Date.now() + 3600_000) });
    expect(canEditPost(v, own, "c1")).toBe(false);
  });
});

describe("отметка решения", () => {
  const topic = { authorId: "u1", categoryId: "c1" };

  it("работает только в категориях вопрос-ответ", () => {
    expect(canMarkSolution(viewer("member"), topic, "qa")).toBe(true);
    expect(canMarkSolution(viewer("member"), topic, "discussion")).toBe(false);
  });

  it("чужую тему решённой отмечает только модератор", () => {
    const stranger = { ...viewer("member"), user: member({ id: "u9" }) };
    expect(canMarkSolution(stranger, topic, "qa")).toBe(false);
    expect(canMarkSolution(viewer("moderator"), topic, "qa")).toBe(true);
  });
});
