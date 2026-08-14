import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import {
  conversation,
  conversationParticipant,
  ignoredUser,
  privateMessage,
  user
} from "../db/schema";
import { appUrl } from "../env";
import { consumeRate } from "../forum/antispam";
import type { WriteResult } from "../forum/write";
import { sendLetter } from "../mail";
import { renderMarkdown, toPlainText } from "../markdown";
import { notifyOne } from "../notifications/dispatch";
import { canWriteAtAll, type Viewer } from "../permissions";

/**
 * Личное общение. Правило, которое здесь важнее всех: игнор односторонний и
 * действует на отправителя — заигнорировавшего нельзя ни позвать в новый диалог,
 * ни достать сообщением в старом.
 */

const MAX_PARTICIPANTS = 10;

export async function startConversation(
  viewer: Viewer,
  input: { usernames: string[]; subject: string; body: string }
): Promise<WriteResult<{ conversationId: string }>> {
  const me = viewer.user;
  if (!me) return { ok: false, error: "Требуется вход" };
  if (!canWriteAtAll(viewer)) {
    return { ok: false, error: "Личные сообщения доступны с подтверждённой почтой" };
  }

  const subject = input.subject.trim();
  if (subject.length < 2) return { ok: false, error: "Укажите тему разговора" };
  if (input.body.trim().length < 1) return { ok: false, error: "Сообщение пустое" };

  const wanted = [
    ...new Set(input.usernames.map((name) => name.trim().replace(/^@/, "").toLowerCase()))
  ].filter(Boolean);

  if (wanted.length === 0) return { ok: false, error: "Укажите собеседника" };
  if (wanted.length > MAX_PARTICIPANTS) {
    return { ok: false, error: `Не больше ${MAX_PARTICIPANTS} собеседников` };
  }

  const recipients = await db
    .select({ id: user.id, username: user.username, name: user.name, email: user.email })
    .from(user)
    .where(inArray(sql`lower(${user.username})`, wanted));

  if (recipients.length !== wanted.length) {
    const found = new Set(recipients.map((row) => row.username.toLowerCase()));
    const missing = wanted.filter((name) => !found.has(name));
    return { ok: false, error: `Нет таких участников: ${missing.join(", ")}` };
  }

  const targets = recipients.filter((row) => row.id !== me.id);
  if (targets.length === 0) return { ok: false, error: "Нельзя написать самому себе" };

  // Игнор проверяется до создания диалога: иначе получится переписка, в которой
  // отправитель говорит в пустоту и не знает об этом.
  const blocking = await db
    .select({ userId: ignoredUser.userId })
    .from(ignoredUser)
    .where(
      and(
        eq(ignoredUser.ignoredUserId, me.id),
        inArray(
          ignoredUser.userId,
          targets.map((row) => row.id)
        )
      )
    );

  if (blocking.length > 0) {
    return { ok: false, error: "Этот участник не принимает от вас сообщения" };
  }

  const withinRate = await consumeRate(`pm:${me.id}`, 30, 3600);
  if (!withinRate) {
    return { ok: false, error: "Слишком много сообщений за час. Сделайте паузу." };
  }

  const rendered = await renderMarkdown(input.body);
  const now = new Date();

  const conversationId = await db.transaction(async (tx) => {
    const [head] = await tx
      .insert(conversation)
      .values({
        subject: subject.slice(0, 180),
        createdById: me.id,
        messagesCount: 1,
        lastMessageAt: now
      })
      .returning({ id: conversation.id });

    await tx
      .insert(conversationParticipant)
      .values([
        { conversationId: head.id, userId: me.id, lastReadAt: now },
        ...targets.map((row) => ({ conversationId: head.id, userId: row.id }))
      ]);

    await tx.insert(privateMessage).values({
      conversationId: head.id,
      authorId: me.id,
      bodyMarkdown: input.body,
      bodyHtml: rendered.html
    });

    return head.id;
  });

  await announce(me, targets, conversationId, subject, input.body);

  return { ok: true, value: { conversationId } };
}

export async function sendMessage(
  viewer: Viewer,
  input: { conversationId: string; body: string }
): Promise<WriteResult<{ messageId: string }>> {
  const me = viewer.user;
  if (!me) return { ok: false, error: "Требуется вход" };
  if (!canWriteAtAll(viewer)) {
    return { ok: false, error: "Личные сообщения доступны с подтверждённой почтой" };
  }
  if (input.body.trim().length < 1) return { ok: false, error: "Сообщение пустое" };

  const [membership] = await db
    .select({ leftAt: conversationParticipant.leftAt })
    .from(conversationParticipant)
    .where(
      and(
        eq(conversationParticipant.conversationId, input.conversationId),
        eq(conversationParticipant.userId, me.id)
      )
    )
    .limit(1);

  if (!membership) return { ok: false, error: "Диалог не найден" };
  if (membership.leftAt) return { ok: false, error: "Вы вышли из этого диалога" };

  const withinRate = await consumeRate(`pm:${me.id}`, 30, 3600);
  if (!withinRate) {
    return { ok: false, error: "Слишком много сообщений за час. Сделайте паузу." };
  }

  const others = await db
    .select({ id: user.id, username: user.username, name: user.name, email: user.email })
    .from(conversationParticipant)
    .innerJoin(user, eq(user.id, conversationParticipant.userId))
    .where(
      and(
        eq(conversationParticipant.conversationId, input.conversationId),
        sql`${conversationParticipant.userId} <> ${me.id}`,
        sql`${conversationParticipant.leftAt} is null`
      )
    );

  const blocking = others.length
    ? await db
        .select({ userId: ignoredUser.userId })
        .from(ignoredUser)
        .where(
          and(
            eq(ignoredUser.ignoredUserId, me.id),
            inArray(
              ignoredUser.userId,
              others.map((row) => row.id)
            )
          )
        )
    : [];

  const blocked = new Set(blocking.map((row) => row.userId));
  const reachable = others.filter((row) => !blocked.has(row.id));

  if (others.length > 0 && reachable.length === 0) {
    return { ok: false, error: "Этот участник не принимает от вас сообщения" };
  }

  const rendered = await renderMarkdown(input.body);
  const now = new Date();

  const [subjectRow] = await db
    .select({ subject: conversation.subject })
    .from(conversation)
    .where(eq(conversation.id, input.conversationId))
    .limit(1);

  const messageId = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(privateMessage)
      .values({
        conversationId: input.conversationId,
        authorId: me.id,
        bodyMarkdown: input.body,
        bodyHtml: rendered.html
      })
      .returning({ id: privateMessage.id });

    await tx
      .update(conversation)
      .set({
        messagesCount: sql`${conversation.messagesCount} + 1`,
        lastMessageAt: now
      })
      .where(eq(conversation.id, input.conversationId));

    // Отправитель по определению прочитал то, что сам написал.
    await tx
      .update(conversationParticipant)
      .set({ lastReadAt: now })
      .where(
        and(
          eq(conversationParticipant.conversationId, input.conversationId),
          eq(conversationParticipant.userId, me.id)
        )
      );

    // Ответ возвращает диалог из архива всем, кто его туда убрал.
    await tx
      .update(conversationParticipant)
      .set({ isArchived: false })
      .where(eq(conversationParticipant.conversationId, input.conversationId));

    return row.id;
  });

  await announce(
    me,
    reachable,
    input.conversationId,
    subjectRow?.subject ?? "Личное сообщение",
    input.body
  );

  return { ok: true, value: { messageId } };
}

/** Уведомление и письмо каждому, до кого сообщение дошло. */
async function announce(
  sender: { id: string; name: string; username: string },
  targets: { id: string; email: string; name: string }[],
  conversationId: string,
  subject: string,
  body: string
): Promise<void> {
  const excerpt = toPlainText(body).slice(0, 240);
  const url = `${appUrl()}/messages/${conversationId}`;

  for (const target of targets) {
    await notifyOne({
      userId: target.id,
      actorId: sender.id,
      type: "private_message",
      conversationId,
      data: {
        subject,
        excerpt,
        actorName: sender.name,
        actorUsername: sender.username
      }
    });

    await sendLetter({
      to: target.email,
      subject: `Личное сообщение: ${subject}`,
      body: `${sender.name} написал вам:\n\n${excerpt}`,
      action: { label: "Открыть переписку", url }
    });
  }
}

export async function markConversationRead(viewer: Viewer, conversationId: string): Promise<void> {
  if (!viewer.user) return;

  await db
    .update(conversationParticipant)
    .set({ lastReadAt: new Date() })
    .where(
      and(
        eq(conversationParticipant.conversationId, conversationId),
        eq(conversationParticipant.userId, viewer.user.id)
      )
    );
}

export async function leaveConversation(
  viewer: Viewer,
  conversationId: string
): Promise<WriteResult<null>> {
  if (!viewer.user) return { ok: false, error: "Требуется вход" };

  await db
    .update(conversationParticipant)
    .set({ leftAt: new Date(), isArchived: true })
    .where(
      and(
        eq(conversationParticipant.conversationId, conversationId),
        eq(conversationParticipant.userId, viewer.user.id)
      )
    );

  return { ok: true, value: null };
}

/** Игнор: решение самого участника, не действие модератора. */
export async function toggleIgnore(
  viewer: Viewer,
  username: string
): Promise<WriteResult<{ ignored: boolean }>> {
  const me = viewer.user;
  if (!me) return { ok: false, error: "Требуется вход" };

  const [target] = await db
    .select({ id: user.id, role: user.role })
    .from(user)
    .where(eq(sql`lower(${user.username})`, username.toLowerCase()))
    .limit(1);

  if (!target) return { ok: false, error: "Участник не найден" };
  if (target.id === me.id) return { ok: false, error: "Себя игнорировать незачем" };
  if (target.role === "admin" || target.role === "moderator") {
    return { ok: false, error: "Модераторов и админов игнорировать нельзя" };
  }

  const [existing] = await db
    .select({ userId: ignoredUser.userId })
    .from(ignoredUser)
    .where(and(eq(ignoredUser.userId, me.id), eq(ignoredUser.ignoredUserId, target.id)))
    .limit(1);

  if (existing) {
    await db
      .delete(ignoredUser)
      .where(and(eq(ignoredUser.userId, me.id), eq(ignoredUser.ignoredUserId, target.id)));
    return { ok: true, value: { ignored: false } };
  }

  await db.insert(ignoredUser).values({ userId: me.id, ignoredUserId: target.id });
  return { ok: true, value: { ignored: true } };
}
