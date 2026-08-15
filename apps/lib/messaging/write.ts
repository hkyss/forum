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
import { err } from "../errors";

/**
 * Private exchange. The rule that matters most here: an ignore is one-sided and acts on the
 * sender — someone who ignored you can be neither pulled into a new conversation nor reached
 * with a message in an old one.
 */

const MAX_PARTICIPANTS = 10;

export async function startConversation(
  viewer: Viewer,
  input: { usernames: string[]; subject: string; body: string }
): Promise<WriteResult<{ conversationId: string }>> {
  const me = viewer.user;
  if (!me) return { ok: false, error: err("signInRequired") };
  if (!canWriteAtAll(viewer)) {
    return { ok: false, error: err("messagesNeedVerifiedEmail") };
  }

  const subject = input.subject.trim();
  if (subject.length < 2) return { ok: false, error: err("subjectMissing") };
  if (input.body.trim().length < 1) return { ok: false, error: err("messageEmpty") };

  const wanted = [
    ...new Set(input.usernames.map((name) => name.trim().replace(/^@/, "").toLowerCase()))
  ].filter(Boolean);

  if (wanted.length === 0) return { ok: false, error: err("recipientMissing") };
  if (wanted.length > MAX_PARTICIPANTS) {
    return { ok: false, error: err("tooManyParticipants", { max: MAX_PARTICIPANTS }) };
  }

  const recipients = await db
    .select({ id: user.id, username: user.username, name: user.name, email: user.email })
    .from(user)
    .where(inArray(sql`lower(${user.username})`, wanted));

  if (recipients.length !== wanted.length) {
    const found = new Set(recipients.map((row) => row.username.toLowerCase()));
    const missing = wanted.filter((name) => !found.has(name));
    return { ok: false, error: err("membersNotFound", { names: missing.join(", ") }) };
  }

  const targets = recipients.filter((row) => row.id !== me.id);
  if (targets.length === 0) return { ok: false, error: err("noMessageToSelf") };

  // The ignore is checked before the conversation is created: otherwise it becomes an
  // exchange where the sender talks into the void without knowing it.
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
    return { ok: false, error: err("recipientIgnoresYou") };
  }

  const withinRate = await consumeRate(`pm:${me.id}`, 30, 3600);
  if (!withinRate) {
    return { ok: false, error: err("tooManyMessages") };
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
  if (!me) return { ok: false, error: err("signInRequired") };
  if (!canWriteAtAll(viewer)) {
    return { ok: false, error: err("messagesNeedVerifiedEmail") };
  }
  if (input.body.trim().length < 1) return { ok: false, error: err("messageEmpty") };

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

  if (!membership) return { ok: false, error: err("conversationNotFound") };
  if (membership.leftAt) return { ok: false, error: err("leftConversation") };

  const withinRate = await consumeRate(`pm:${me.id}`, 30, 3600);
  if (!withinRate) {
    return { ok: false, error: err("tooManyMessages") };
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
    return { ok: false, error: err("recipientIgnoresYou") };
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

    // The sender has by definition read what they wrote themselves.
    await tx
      .update(conversationParticipant)
      .set({ lastReadAt: now })
      .where(
        and(
          eq(conversationParticipant.conversationId, input.conversationId),
          eq(conversationParticipant.userId, me.id)
        )
      );

    // A reply brings the conversation back from the archive for everyone who filed it there.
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
    subjectRow?.subject ?? "Private message",
    input.body
  );

  return { ok: true, value: { messageId } };
}

/** A notification and a letter for everyone the message reached. */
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
      kind: "private_message",
      to: target.email,
      subject: `Private message: ${subject}`,
      body: `${sender.name} wrote to you:\n\n${excerpt}`,
      action: { label: "Open the conversation", url }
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
  if (!viewer.user) return { ok: false, error: err("signInRequired") };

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

/** An ignore: the member's own decision, not a moderator action. */
export async function toggleIgnore(
  viewer: Viewer,
  username: string
): Promise<WriteResult<{ ignored: boolean }>> {
  const me = viewer.user;
  if (!me) return { ok: false, error: err("signInRequired") };

  const [target] = await db
    .select({ id: user.id, role: user.role })
    .from(user)
    .where(eq(sql`lower(${user.username})`, username.toLowerCase()))
    .limit(1);

  if (!target) return { ok: false, error: err("memberNotFound") };
  if (target.id === me.id) return { ok: false, error: err("noIgnoreSelf") };
  if (target.role === "admin" || target.role === "moderator") {
    return { ok: false, error: err("noIgnoreStaff") };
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
