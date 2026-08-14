/**
 * Приём жалоб. Проверяется не «жалоба сохранилась», а три правила, которые её
 * ограничивают: жаловаться можно только на видимое, только по одному разу и
 * не на себя.
 */
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, sql as rawSql } from "../lib/db";
import { actionRate, category, post, report, topic, user } from "../lib/db/schema";
import { fileReport, resolveReport } from "../lib/moderation/actions";
import { describeTarget } from "../lib/moderation/target";
import { createTopic } from "../lib/forum/write";
import type { CurrentUser } from "../lib/auth/session";
import type { Viewer } from "../lib/permissions";

const RUN = `rp-${Date.now().toString(36)}`;

const ids = {
  author: `${RUN}-author`,
  reporter: `${RUN}-reporter`,
  moderator: `${RUN}-moderator`
};

let openTopicId = "";
let openPostId = "";
let staffPostId = "";
const topicIds: string[] = [];

function viewerFor(key: keyof typeof ids, role: "member" | "moderator" = "member"): Viewer {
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

  return { user: person, role, moderatedCategoryIds: [] };
}

beforeAll(async () => {
  await db.insert(user).values(
    (Object.keys(ids) as (keyof typeof ids)[]).map((key) => ({
      id: ids[key],
      name: `Тест ${key}`,
      username: `${RUN}-${key}`,
      email: `${RUN}-${key}@example.com`,
      emailVerified: true,
      role: key === "moderator" ? ("moderator" as const) : ("member" as const),
      isTrusted: true
    }))
  );

  await db.insert(category).values([
    {
      slug: `${RUN}-open`,
      name: "Открытая для жалоб",
      position: 950,
      minRoleRead: "guest",
      minRoleCreateTopic: "member",
      minRoleReply: "member"
    },
    {
      slug: `${RUN}-staff`,
      name: "Закрытая для жалоб",
      position: 951,
      minRoleRead: "moderator",
      minRoleCreateTopic: "moderator",
      minRoleReply: "moderator"
    }
  ]);

  const open = await createTopic(viewerFor("author"), {
    categorySlug: `${RUN}-open`,
    title: "Тема, на которую пожалуются",
    body: "Содержимое открытой темы."
  });
  if (!open.ok) throw new Error("не удалось создать открытую тему");

  const [openRow] = await db.select().from(topic).where(eq(topic.slug, open.value.slug));
  openTopicId = openRow.id;
  topicIds.push(openRow.id);
  const [openPost] = await db.select().from(post).where(eq(post.topicId, openRow.id));
  openPostId = openPost.id;

  const staff = await createTopic(viewerFor("moderator", "moderator"), {
    categorySlug: `${RUN}-staff`,
    title: "Внутренняя тема",
    body: "Содержимое закрытой темы."
  });
  if (!staff.ok) throw new Error("не удалось создать закрытую тему");

  const [staffRow] = await db.select().from(topic).where(eq(topic.slug, staff.value.slug));
  topicIds.push(staffRow.id);
  const [staffPost] = await db.select().from(post).where(eq(post.topicId, staffRow.id));
  staffPostId = staffPost.id;
});

afterAll(async () => {
  await db.delete(report).where(inArray(report.reporterId, Object.values(ids)));
  await db.delete(post).where(inArray(post.topicId, topicIds));
  await db.delete(topic).where(inArray(topic.id, topicIds));
  await db.delete(category).where(inArray(category.slug, [`${RUN}-open`, `${RUN}-staff`]));
  await db.delete(actionRate).where(
    inArray(
      actionRate.key,
      Object.values(ids).map((id) => `report:${id}`)
    )
  );
  await db.delete(user).where(inArray(user.id, Object.values(ids)));
  await rawSql.end();
});

describe("что можно обжаловать", () => {
  it("видимое сообщение — можно", async () => {
    const result = await fileReport(viewerFor("reporter"), {
      targetType: "post",
      targetId: openPostId,
      reason: "spam",
      details: "Похоже на рекламу."
    });

    expect(result.ok).toBe(true);
  });

  it("сообщение из закрытого раздела — нельзя, и это не подтверждает его существование", async () => {
    const result = await fileReport(viewerFor("reporter"), {
      targetType: "post",
      targetId: staffPostId,
      reason: "spam"
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    // Ответ такой же, как для несуществующего объекта.
    expect(result.error).toContain("Не удалось найти");
  });

  it("несуществующее — нельзя", async () => {
    const result = await fileReport(viewerFor("reporter"), {
      targetType: "post",
      targetId: "00000000-0000-4000-8000-000000000000",
      reason: "abuse"
    });

    expect(result.ok).toBe(false);
  });

  it("на себя — нельзя", async () => {
    const result = await fileReport(viewerFor("reporter"), {
      targetType: "user",
      targetId: ids.reporter,
      reason: "other",
      details: "Проверка."
    });

    expect(result.ok).toBe(false);
  });
});

describe("повторные жалобы", () => {
  it("вторая на тот же объект отклоняется, пока первая открыта", async () => {
    const again = await fileReport(viewerFor("reporter"), {
      targetType: "post",
      targetId: openPostId,
      reason: "abuse"
    });

    expect(again.ok).toBe(false);
    if (again.ok) return;
    expect(again.error).toContain("уже пожаловались");
  });

  it("после разбора можно пожаловаться снова", async () => {
    const [existing] = await db
      .select({ id: report.id })
      .from(report)
      .where(eq(report.reporterId, ids.reporter))
      .limit(1);

    await resolveReport(viewerFor("moderator", "moderator"), {
      reportId: existing.id,
      state: "resolved",
      note: "Разобрались."
    });

    const again = await fileReport(viewerFor("reporter"), {
      targetType: "post",
      targetId: openPostId,
      reason: "abuse"
    });

    expect(again.ok).toBe(true);
  });

  it("другой участник жалуется на тот же объект независимо", async () => {
    const other = await fileReport(viewerFor("author"), {
      targetType: "post",
      targetId: openPostId,
      reason: "off_topic"
    });

    expect(other.ok).toBe(true);
  });
});

describe("описание обжалуемого", () => {
  it("для темы даёт заголовок и ссылку", async () => {
    const preview = await describeTarget(viewerFor("reporter"), "topic", openTopicId);

    expect(preview?.title).toBe("Тема, на которую пожалуются");
    expect(preview?.href).toContain("/t/");
  });

  it("для участника даёт имя и адрес профиля", async () => {
    const preview = await describeTarget(viewerFor("reporter"), "user", ids.author);

    expect(preview?.title).toContain(`@${RUN}-author`);
    expect(preview?.href).toBe(`/u/${RUN}-author`);
  });
});
