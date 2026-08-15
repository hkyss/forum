/**
 * Badges and the digest against a real database.
 *
 * For badges what matters is idempotence: the job is queued after every post, and awarding a
 * badge again must neither congratulate twice nor move a counter. For the digest the concern
 * is a different one — a letter must not tell its reader about sections they cannot enter.
 */
import { eq, inArray, like } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, sql as rawSql } from "../lib/db";
import {
  badge,
  category,
  digestPreference,
  notification,
  notificationPreference,
  post,
  topic,
  unsubscribeToken,
  user,
  userBadge
} from "../lib/db/schema";
import { awardBadgeManually, evaluateBadges, listBadges, revokeBadge } from "../lib/badges";
import { buildDigest, unsubscribeByToken, usersDueForDigest } from "../lib/notifications/digest";
import { createTopic } from "../lib/forum/write";
import type { CurrentUser } from "../lib/auth/session";
import type { Viewer } from "../lib/permissions";

const RUN = `bd-${Date.now().toString(36)}`;

const ids = { admin: `${RUN}-admin`, member: `${RUN}-member`, staff: `${RUN}-staff` };
const topicIds: string[] = [];
const badgeSlugs = [`${RUN}-poster`, `${RUN}-veteran`, `${RUN}-manual`];

function viewerFor(key: keyof typeof ids, role: "admin" | "member" | "moderator"): Viewer {
  const person: CurrentUser = {
    id: ids[key],
    name: `Тест ${key}`,
    username: `${RUN}-${key}`,
    email: `${RUN}-${key}@example.com`,
    image: null,
    role,
    locale: "ru",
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

beforeAll(async () => {
  await db.insert(user).values([
    {
      id: ids.admin,
      name: "Тест админ",
      username: `${RUN}-admin`,
      email: `${RUN}-admin@example.com`,
      emailVerified: true,
      role: "admin",
      isTrusted: true
    },
    {
      id: ids.member,
      name: "Тест участник",
      username: `${RUN}-member`,
      email: `${RUN}-member@example.com`,
      emailVerified: true,
      role: "member",
      isTrusted: true,
      postsCount: 5
    },
    {
      id: ids.staff,
      name: "Тест модератор",
      username: `${RUN}-staff`,
      email: `${RUN}-staff@example.com`,
      emailVerified: true,
      role: "moderator",
      isTrusted: true
    }
  ]);

  await db.insert(badge).values([
    {
      slug: badgeSlugs[0],
      name: "Тестовый автор",
      description: "Три сообщения.",
      kind: "automatic",
      rule: { metric: "posts", threshold: 3 }
    },
    {
      slug: badgeSlugs[1],
      name: "Тестовый ветеран",
      description: "Тысяча дней на форуме.",
      kind: "automatic",
      rule: { metric: "days", threshold: 1000 }
    },
    {
      slug: badgeSlugs[2],
      name: "Тестовая награда",
      description: "Выдаётся руками.",
      kind: "manual"
    }
  ]);

  await db.insert(category).values([
    {
      slug: `${RUN}-open`,
      name: "Открытый раздел",
      position: 980,
      minRoleRead: "guest",
      minRoleCreateTopic: "member",
      minRoleReply: "member"
    },
    {
      slug: `${RUN}-staff`,
      name: "Закрытый раздел",
      position: 981,
      minRoleRead: "moderator",
      minRoleCreateTopic: "moderator",
      minRoleReply: "moderator"
    }
  ]);
});

afterAll(async () => {
  await db.delete(userBadge).where(inArray(userBadge.userId, Object.values(ids)));
  await db.delete(badge).where(inArray(badge.slug, badgeSlugs));
  await db.delete(notification).where(inArray(notification.userId, Object.values(ids)));
  await db
    .delete(notificationPreference)
    .where(inArray(notificationPreference.userId, Object.values(ids)));
  await db.delete(digestPreference).where(inArray(digestPreference.userId, Object.values(ids)));
  await db.delete(unsubscribeToken).where(inArray(unsubscribeToken.userId, Object.values(ids)));
  await db.delete(post).where(inArray(post.topicId, topicIds.length ? topicIds : [""]));
  if (topicIds.length) await db.delete(topic).where(inArray(topic.id, topicIds));
  await db.delete(category).where(like(category.slug, `${RUN}%`));
  await db.delete(user).where(inArray(user.id, Object.values(ids)));
  await rawSql.end();
});

describe("awarding badges", () => {
  it("awards a reached threshold and not an unreached one", async () => {
    const awarded = await evaluateBadges(ids.member);

    // Five posts — "author" is earned; a thousand days on the forum nobody has.
    expect(awarded).toContain(badgeSlugs[0]);
    expect(awarded).not.toContain(badgeSlugs[1]);
  });

  it("congratulates exactly once", async () => {
    const before = await db.select().from(notification).where(eq(notification.userId, ids.member));

    const again = await evaluateBadges(ids.member);
    expect(again).toEqual([]);

    const after = await db.select().from(notification).where(eq(notification.userId, ids.member));

    expect(after.length).toBe(before.length);
  });

  it("does not move the holder count on a repeat recompute", async () => {
    await evaluateBadges(ids.member);

    const [row] = await db
      .select({ awardedCount: badge.awardedCount })
      .from(badge)
      .where(eq(badge.slug, badgeSlugs[0]));

    expect(row.awardedCount).toBe(1);
  });

  it("a manual badge is never awarded automatically", async () => {
    const badges = await listBadges(viewerFor("member", "member"));
    const manual = badges.find((item) => item.slug === badgeSlugs[2]);

    expect(manual?.kind).toBe("manual");
    expect(manual?.owned).toBe(false);
  });
});

describe("awarding by hand", () => {
  it("is open to an admin and closed to a member", async () => {
    const denied = await awardBadgeManually(viewerFor("member", "member"), {
      username: `${RUN}-member`,
      badgeSlug: badgeSlugs[2]
    });
    expect(denied.ok).toBe(false);

    const granted = await awardBadgeManually(viewerFor("admin", "admin"), {
      username: `${RUN}-member`,
      badgeSlug: badgeSlugs[2]
    });
    expect(granted.ok).toBe(true);
  });

  it("does not award one badge twice", async () => {
    const again = await awardBadgeManually(viewerFor("admin", "admin"), {
      username: `${RUN}-member`,
      badgeSlug: badgeSlugs[2]
    });

    expect(again.ok).toBe(false);
    if (again.ok) return;
    expect(again.error.key).toBe("badgeAlreadyHeld");
  });

  it("is removed along with the counter", async () => {
    const removed = await revokeBadge(viewerFor("admin", "admin"), {
      username: `${RUN}-member`,
      badgeSlug: badgeSlugs[2]
    });
    expect(removed.ok).toBe(true);

    const [row] = await db
      .select({ awardedCount: badge.awardedCount })
      .from(badge)
      .where(eq(badge.slug, badgeSlugs[2]));

    expect(row.awardedCount).toBe(0);
  });
});

describe("the digest", () => {
  beforeAll(async () => {
    const open = await createTopic(viewerFor("member", "member"), {
      categorySlug: `${RUN}-open`,
      title: "Открытая тема для сводки",
      body: "Текст."
    });
    if (!open.ok) throw new Error(open.error.key);
    const [openRow] = await db.select().from(topic).where(eq(topic.slug, open.value.slug));
    topicIds.push(openRow.id);

    const closed = await createTopic(viewerFor("staff", "moderator"), {
      categorySlug: `${RUN}-staff`,
      title: "Закрытая тема для сводки",
      body: "Текст."
    });
    if (!closed.ok) throw new Error(closed.error.key);
    const [closedRow] = await db.select().from(topic).where(eq(topic.slug, closed.value.slug));
    topicIds.push(closedRow.id);
  });

  it("does not show a member topics from a closed section", async () => {
    const since = new Date(Date.now() - 3600_000);

    const forMember = await buildDigest(viewerFor("member", "member"), since);
    const titles = forMember.topics.map((item) => item.title);

    expect(titles).toContain("Открытая тема для сводки");
    expect(titles).not.toContain("Закрытая тема для сводки");
  });

  it("a moderator does see the closed topic", async () => {
    const since = new Date(Date.now() - 3600_000);

    const forStaff = await buildDigest(viewerFor("staff", "moderator"), since);
    const titles = forStaff.topics.map((item) => item.title);

    expect(titles).toContain("Закрытая тема для сводки");
  });

  it("counts unread items that did not make earlier letters", async () => {
    await db.insert(notification).values({
      userId: ids.member,
      type: "reply",
      data: {}
    });

    const digest = await buildDigest(
      viewerFor("member", "member"),
      new Date(Date.now() - 3600_000)
    );
    expect(digest.missedNotifications).toBeGreaterThan(0);
  });

  it("whoever has the digest on and is past due lands in the queue", async () => {
    await db.insert(digestPreference).values({
      userId: ids.member,
      enabled: true,
      frequency: "daily",
      lastSentAt: new Date(Date.now() - 48 * 3600_000)
    });

    const due = await usersDueForDigest();
    expect(due).toContain(ids.member);
  });

  it("a switched-off digest never lands in the queue", async () => {
    await db
      .update(digestPreference)
      .set({ enabled: false })
      .where(eq(digestPreference.userId, ids.member));

    const due = await usersDueForDigest();
    expect(due).not.toContain(ids.member);
  });
});

describe("unsubscribing by a link from a letter", () => {
  it("turns mail off entirely, not just one stream", async () => {
    const token = `${RUN}token`;
    await db.insert(unsubscribeToken).values({ token, userId: ids.admin });

    const result = await unsubscribeByToken(token);
    expect(result.ok).toBe(true);
    expect(result.email).toBe(`${RUN}-admin@example.com`);

    const preferences = await db
      .select()
      .from(notificationPreference)
      .where(eq(notificationPreference.userId, ids.admin));

    expect(preferences.length).toBeGreaterThan(0);
    expect(preferences.every((row) => row.email === false)).toBe(true);

    const [digest] = await db
      .select()
      .from(digestPreference)
      .where(eq(digestPreference.userId, ids.admin));

    expect(digest.enabled).toBe(false);
  });

  it("does nothing for somebody else's token", async () => {
    const result = await unsubscribeByToken("такого-токена-нет");
    expect(result.ok).toBe(false);
  });
});
