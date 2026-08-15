import { relations } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { contentStateEnum } from "./enums";

/** A private exchange between two or more members, living outside the categories. */
export const conversation = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    subject: text("subject").notNull(),
    createdById: text("created_by_id").references(() => user.id, { onDelete: "set null" }),
    messagesCount: integer("messages_count").notNull().default(0),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [index("conversations_last_message_idx").on(t.lastMessageAt)]
);

export const conversationParticipant = pgTable(
  "conversation_participants",
  {
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    lastReadAt: timestamp("last_read_at", { withTimezone: true }),
    isArchived: boolean("is_archived").notNull().default(false),
    /** The member left the conversation, but the old messages stay visible to them. */
    leftAt: timestamp("left_at", { withTimezone: true }),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    primaryKey({ columns: [t.conversationId, t.userId] }),
    index("conversation_participants_user_idx").on(t.userId, t.isArchived)
  ]
);

export const privateMessage = pgTable(
  "private_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    authorId: text("author_id").references(() => user.id, { onDelete: "set null" }),
    bodyMarkdown: text("body_markdown").notNull(),
    bodyHtml: text("body_html").notNull(),
    state: contentStateEnum("state").notNull().default("visible"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    editedAt: timestamp("edited_at", { withTimezone: true })
  },
  (t) => [index("private_messages_conversation_idx").on(t.conversationId, t.createdAt)]
);

/**
 * An ignore: a member's own decision not to receive conversations from another and not to see
 * their posts. Not to be confused with a ban — that is placed by a moderator and holds for
 * everyone.
 */
export const ignoredUser = pgTable(
  "ignored_users",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    ignoredUserId: text("ignored_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.ignoredUserId] }),
    index("ignored_users_ignored_idx").on(t.ignoredUserId)
  ]
);

export const conversationRelations = relations(conversation, ({ one, many }) => ({
  createdBy: one(user, { fields: [conversation.createdById], references: [user.id] }),
  participants: many(conversationParticipant),
  messages: many(privateMessage)
}));

export const conversationParticipantRelations = relations(conversationParticipant, ({ one }) => ({
  conversation: one(conversation, {
    fields: [conversationParticipant.conversationId],
    references: [conversation.id]
  }),
  user: one(user, { fields: [conversationParticipant.userId], references: [user.id] })
}));

export const privateMessageRelations = relations(privateMessage, ({ one }) => ({
  conversation: one(conversation, {
    fields: [privateMessage.conversationId],
    references: [conversation.id]
  }),
  author: one(user, { fields: [privateMessage.authorId], references: [user.id] })
}));
