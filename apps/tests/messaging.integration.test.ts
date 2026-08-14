/**
 * Личное общение против настоящей базы. Главное, что здесь проверяется, —
 * односторонний игнор: он обязан останавливать отправителя и не оставлять
 * получателю ни одного сообщения.
 */
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, sql as rawSql } from "../lib/db";
import {
  conversation,
  conversationParticipant,
  ignoredUser,
  privateMessage,
  user
} from "../lib/db/schema";
import { getConversation, listConversations, unreadConversations } from "../lib/messaging/queries";
import { sendMessage, startConversation, toggleIgnore } from "../lib/messaging/write";
import type { CurrentUser } from "../lib/auth/session";
import type { Viewer } from "../lib/permissions";

const RUN = `pm-${Date.now().toString(36)}`;

const ids: Record<"anna" | "boris" | "clara", string> = {
  anna: `${RUN}-anna`,
  boris: `${RUN}-boris`,
  clara: `${RUN}-clara`
};

const conversationIds: string[] = [];

function viewerFor(key: keyof typeof ids): Viewer {
  const person: CurrentUser = {
    id: ids[key],
    name: `Тест ${key}`,
    username: `${RUN}-${key}`,
    email: `${RUN}-${key}@example.com`,
    image: null,
    role: "member",
    locale: "ru",
    timezone: "UTC",
    reputation: 0,
    emailVerified: true,
    twoFactorEnabled: false,
    banned: false,
    mutedUntil: null,
    isTrusted: true
  };

  return { user: person, role: "member", moderatedCategoryIds: [] };
}

beforeAll(async () => {
  await db.insert(user).values(
    (Object.keys(ids) as (keyof typeof ids)[]).map((key) => ({
      id: ids[key],
      name: `Тест ${key}`,
      username: `${RUN}-${key}`,
      email: `${RUN}-${key}@example.com`,
      emailVerified: true,
      role: "member" as const,
      isTrusted: true
    }))
  );
});

afterAll(async () => {
  if (conversationIds.length) {
    await db.delete(privateMessage).where(inArray(privateMessage.conversationId, conversationIds));
    await db
      .delete(conversationParticipant)
      .where(inArray(conversationParticipant.conversationId, conversationIds));
    await db.delete(conversation).where(inArray(conversation.id, conversationIds));
  }
  await db.delete(ignoredUser).where(inArray(ignoredUser.userId, Object.values(ids)));
  await db.delete(user).where(inArray(user.id, Object.values(ids)));
  await rawSql.end();
});

describe("диалоги", () => {
  it("заводится и виден обоим собеседникам", async () => {
    const result = await startConversation(viewerFor("anna"), {
      usernames: [`${RUN}-boris`],
      subject: "Первый разговор",
      body: "Привет, это личное сообщение."
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    conversationIds.push(result.value.conversationId);

    const forAnna = await getConversation(viewerFor("anna"), result.value.conversationId);
    const forBoris = await getConversation(viewerFor("boris"), result.value.conversationId);

    expect(forAnna?.messages).toHaveLength(1);
    expect(forBoris?.subject).toBe("Первый разговор");
    expect(forBoris?.canWrite).toBe(true);
  });

  it("посторонний не видит чужую переписку", async () => {
    const [id] = conversationIds;
    const forClara = await getConversation(viewerFor("clara"), id);

    expect(forClara).toBeNull();
  });

  it("непрочитанным считается только у получателя", async () => {
    // Автор прочитал то, что сам отправил; собеседник — ещё нет.
    expect(await unreadConversations(viewerFor("anna"))).toBe(0);
    expect(await unreadConversations(viewerFor("boris"))).toBe(1);
  });

  it("ответ виден в списке диалогов отправителя", async () => {
    const [id] = conversationIds;

    const sent = await sendMessage(viewerFor("boris"), {
      conversationId: id,
      body: "И тебе привет."
    });
    expect(sent.ok).toBe(true);

    const list = await listConversations(viewerFor("boris"));
    const thread = list.find((item) => item.id === id);

    expect(thread?.messagesCount).toBe(2);
    expect(thread?.participants.map((person) => person.username)).toEqual([`${RUN}-anna`]);
  });

  it("нельзя написать самому себе", async () => {
    const result = await startConversation(viewerFor("anna"), {
      usernames: [`${RUN}-anna`],
      subject: "Сам с собой",
      body: "Эй."
    });

    expect(result.ok).toBe(false);
  });

  it("несуществующий собеседник называется поимённо", async () => {
    const result = await startConversation(viewerFor("anna"), {
      usernames: ["никого-такого-нет"],
      subject: "В пустоту",
      body: "Есть кто?"
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("никого-такого-нет");
  });
});

describe("игнор", () => {
  it("останавливает новый диалог от заигнорированного", async () => {
    const ignore = await toggleIgnore(viewerFor("clara"), `${RUN}-anna`);
    expect(ignore.ok && ignore.value.ignored).toBe(true);

    const attempt = await startConversation(viewerFor("anna"), {
      usernames: [`${RUN}-clara`],
      subject: "Не дойдёт",
      body: "Проверка."
    });

    expect(attempt.ok).toBe(false);

    // Ни одного диалога у Клары от этой попытки появиться не должно.
    const list = await listConversations(viewerFor("clara"));
    expect(list).toHaveLength(0);
  });

  it("действует в одну сторону: заигнорировавший писать может", async () => {
    const result = await startConversation(viewerFor("clara"), {
      usernames: [`${RUN}-anna`],
      subject: "А в эту сторону можно",
      body: "Пишу сама."
    });

    expect(result.ok).toBe(true);
    if (result.ok) conversationIds.push(result.value.conversationId);
  });

  it("снимается тем же действием", async () => {
    const removed = await toggleIgnore(viewerFor("clara"), `${RUN}-anna`);
    expect(removed.ok && removed.value.ignored).toBe(false);

    const attempt = await startConversation(viewerFor("anna"), {
      usernames: [`${RUN}-clara`],
      subject: "Теперь дойдёт",
      body: "Проверка после снятия."
    });

    expect(attempt.ok).toBe(true);
    if (attempt.ok) conversationIds.push(attempt.value.conversationId);
  });

  it("модератора игнорировать нельзя", async () => {
    await db.update(user).set({ role: "moderator" }).where(eq(user.id, ids.boris));

    const attempt = await toggleIgnore(viewerFor("clara"), `${RUN}-boris`);

    expect(attempt.ok).toBe(false);
    await db.update(user).set({ role: "member" }).where(eq(user.id, ids.boris));
  });
});
