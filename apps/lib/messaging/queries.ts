import { and, desc, eq, gt, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "../db";
import {
  conversation,
  conversationParticipant,
  ignoredUser,
  privateMessage,
  user
} from "../db/schema";
import type { Viewer } from "../permissions";

export type ConversationSummary = {
  id: string;
  subject: string;
  lastMessageAt: Date;
  messagesCount: number;
  unread: boolean;
  participants: { username: string; name: string; image: string | null }[];
};

/**
 * A member's conversations. Unreadness is computed by comparing their marker with the time of
 * the last message — there is no separate counter, so nothing can drift out of step with
 * reality.
 */
export async function listConversations(viewer: Viewer): Promise<ConversationSummary[]> {
  if (!viewer.user) return [];
  const me = viewer.user.id;

  const rows = await db
    .select({
      id: conversation.id,
      subject: conversation.subject,
      lastMessageAt: conversation.lastMessageAt,
      messagesCount: conversation.messagesCount,
      lastReadAt: conversationParticipant.lastReadAt
    })
    .from(conversationParticipant)
    .innerJoin(conversation, eq(conversation.id, conversationParticipant.conversationId))
    .where(
      and(eq(conversationParticipant.userId, me), eq(conversationParticipant.isArchived, false))
    )
    .orderBy(desc(conversation.lastMessageAt))
    .limit(100);

  if (rows.length === 0) return [];

  const others = await db
    .select({
      conversationId: conversationParticipant.conversationId,
      username: user.username,
      name: user.name,
      image: user.image
    })
    .from(conversationParticipant)
    .innerJoin(user, eq(user.id, conversationParticipant.userId))
    .where(
      and(
        inArray(
          conversationParticipant.conversationId,
          rows.map((row) => row.id)
        ),
        ne(conversationParticipant.userId, me)
      )
    );

  const byConversation = new Map<string, ConversationSummary["participants"]>();
  for (const row of others) {
    const list = byConversation.get(row.conversationId) ?? [];
    list.push({ username: row.username, name: row.name, image: row.image });
    byConversation.set(row.conversationId, list);
  }

  return rows.map((row) => ({
    id: row.id,
    subject: row.subject,
    lastMessageAt: row.lastMessageAt,
    messagesCount: row.messagesCount,
    unread: !row.lastReadAt || row.lastReadAt.getTime() < row.lastMessageAt.getTime(),
    participants: byConversation.get(row.id) ?? []
  }));
}

export type ConversationThread = {
  id: string;
  subject: string;
  canWrite: boolean;
  participants: { id: string; username: string; name: string; image: string | null }[];
  messages: {
    id: string;
    bodyHtml: string;
    createdAt: Date;
    editedAt: Date | null;
    state: "visible" | "hidden" | "deleted";
    author: {
      id: string | null;
      username: string | null;
      name: string | null;
      image: string | null;
    };
  }[];
};

/**
 * A whole conversation. It returns null for anyone not in it: privacy is checked here once,
 * in one place.
 */
export async function getConversation(
  viewer: Viewer,
  conversationId: string
): Promise<ConversationThread | null> {
  if (!viewer.user) return null;
  const me = viewer.user.id;

  const [membership] = await db
    .select({ leftAt: conversationParticipant.leftAt })
    .from(conversationParticipant)
    .where(
      and(
        eq(conversationParticipant.conversationId, conversationId),
        eq(conversationParticipant.userId, me)
      )
    )
    .limit(1);

  if (!membership) return null;

  const [head] = await db
    .select({ id: conversation.id, subject: conversation.subject })
    .from(conversation)
    .where(eq(conversation.id, conversationId))
    .limit(1);

  if (!head) return null;

  const participants = await db
    .select({
      id: user.id,
      username: user.username,
      name: user.name,
      image: user.image
    })
    .from(conversationParticipant)
    .innerJoin(user, eq(user.id, conversationParticipant.userId))
    .where(eq(conversationParticipant.conversationId, conversationId));

  const messages = await db
    .select({
      id: privateMessage.id,
      bodyHtml: privateMessage.bodyHtml,
      createdAt: privateMessage.createdAt,
      editedAt: privateMessage.editedAt,
      state: privateMessage.state,
      authorId: user.id,
      authorUsername: user.username,
      authorName: user.name,
      authorImage: user.image
    })
    .from(privateMessage)
    .leftJoin(user, eq(user.id, privateMessage.authorId))
    .where(eq(privateMessage.conversationId, conversationId))
    .orderBy(privateMessage.createdAt)
    .limit(500);

  return {
    id: head.id,
    subject: head.subject,
    // Someone who left keeps seeing the exchange but cannot write into it.
    canWrite: membership.leftAt === null,
    participants,
    messages: messages.map((row) => ({
      id: row.id,
      bodyHtml: row.bodyHtml,
      createdAt: row.createdAt,
      editedAt: row.editedAt,
      state: row.state,
      author: {
        id: row.authorId,
        username: row.authorUsername,
        name: row.authorName,
        image: row.authorImage
      }
    }))
  };
}

/** How many conversations are waiting. Shown as a badge in the header. */
export async function unreadConversations(viewer: Viewer): Promise<number> {
  if (!viewer.user) return 0;

  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(conversationParticipant)
    .innerJoin(conversation, eq(conversation.id, conversationParticipant.conversationId))
    .where(
      and(
        eq(conversationParticipant.userId, viewer.user.id),
        eq(conversationParticipant.isArchived, false),
        or(
          isNull(conversationParticipant.lastReadAt),
          gt(conversation.lastMessageAt, conversationParticipant.lastReadAt)
        )
      )
    );

  return row?.count ?? 0;
}

/** Who this member ignores — so writing to them is not offered. */
export async function ignoredBy(userId: string): Promise<Set<string>> {
  const rows = await db
    .select({ ignoredUserId: ignoredUser.ignoredUserId })
    .from(ignoredUser)
    .where(eq(ignoredUser.userId, userId));

  return new Set(rows.map((row) => row.ignoredUserId));
}
