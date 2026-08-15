/**
 * Private exchange against a real database. What is really being checked is that ignore works
 * one way: it has to stop the sender and leave the person who placed it not one message.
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

  return { user: person, role: "member", moderatedCategoryIds: [], membership: null };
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

describe("conversations", () => {
  it("is created and visible to both people", async () => {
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

  it("an outsider does not see somebody else's exchange", async () => {
    const [id] = conversationIds;
    const forClara = await getConversation(viewerFor("clara"), id);

    expect(forClara).toBeNull();
  });

  it("counts as unread only for the recipient", async () => {
    // The author has read what they sent themselves; the other side has not.
    expect(await unreadConversations(viewerFor("anna"))).toBe(0);
    expect(await unreadConversations(viewerFor("boris"))).toBe(1);
  });

  it("a reply shows in the sender's conversation list", async () => {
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

  it("you cannot write to yourself", async () => {
    const result = await startConversation(viewerFor("anna"), {
      usernames: [`${RUN}-anna`],
      subject: "Сам с собой",
      body: "Эй."
    });

    expect(result.ok).toBe(false);
  });

  it("a non-existent recipient is named", async () => {
    const result = await startConversation(viewerFor("anna"), {
      usernames: ["никого-такого-нет"],
      subject: "В пустоту",
      body: "Есть кто?"
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(String(result.error.params?.names)).toContain("никого-такого-нет");
  });
});

describe("ignoring", () => {
  it("stops a new conversation from the ignored person", async () => {
    const ignore = await toggleIgnore(viewerFor("clara"), `${RUN}-anna`);
    expect(ignore.ok && ignore.value.ignored).toBe(true);

    const attempt = await startConversation(viewerFor("anna"), {
      usernames: [`${RUN}-clara`],
      subject: "Не дойдёт",
      body: "Проверка."
    });

    expect(attempt.ok).toBe(false);

    // Clara must not gain a single conversation from that attempt.
    const list = await listConversations(viewerFor("clara"));
    expect(list).toHaveLength(0);
  });

  it("acts one way: whoever placed it may still write", async () => {
    const result = await startConversation(viewerFor("clara"), {
      usernames: [`${RUN}-anna`],
      subject: "А в эту сторону можно",
      body: "Пишу сама."
    });

    expect(result.ok).toBe(true);
    if (result.ok) conversationIds.push(result.value.conversationId);
  });

  it("is lifted by the same action", async () => {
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

  it("a moderator cannot be ignored", async () => {
    await db.update(user).set({ role: "moderator" }).where(eq(user.id, ids.boris));

    const attempt = await toggleIgnore(viewerFor("clara"), `${RUN}-boris`);

    expect(attempt.ok).toBe(false);
    await db.update(user).set({ role: "member" }).where(eq(user.id, ids.boris));
  });
});
