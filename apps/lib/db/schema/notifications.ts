import { relations } from "drizzle-orm";
import {
  boolean,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { post, topic } from "./forum";
import { notificationTypeEnum } from "./enums";

export const notification = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Кому. */
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Кто вызвал событие. Пусто для системных. */
    actorId: text("actor_id").references(() => user.id, { onDelete: "cascade" }),
    type: notificationTypeEnum("type").notNull(),
    topicId: uuid("topic_id").references(() => topic.id, { onDelete: "cascade" }),
    postId: uuid("post_id").references(() => post.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id"),
    /** Всё, что нужно, чтобы отрисовать строку без дополнительных запросов. */
    data: jsonb("data").$type<Record<string, unknown>>(),
    readAt: timestamp("read_at", { withTimezone: true }),
    /** Отмечается, когда событие ушло в письмо — чтобы дайджест его не повторял. */
    emailedAt: timestamp("emailed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    // Лента колокольчика и счётчик непрочитанного читают именно этот индекс.
    index("notifications_user_idx").on(t.userId, t.readAt, t.createdAt),
    index("notifications_digest_idx").on(t.userId, t.emailedAt, t.createdAt)
  ]
);

/** Матрица «тип события × канал». Отсутствие строки означает значения по умолчанию. */
export const notificationPreference = pgTable(
  "notification_preferences",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    type: notificationTypeEnum("type").notNull(),
    inApp: boolean("in_app").notNull().default(true),
    email: boolean("email").notNull().default(true),
    push: boolean("push").notNull().default(false)
  },
  (t) => [primaryKey({ columns: [t.userId, t.type] })]
);

/** Настройки дайджеста. Отдельно от матрицы: это не тип события, а расписание. */
export const digestPreference = pgTable("digest_preferences", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  enabled: boolean("enabled").notNull().default(true),
  /** daily | weekly */
  frequency: text("frequency", { enum: ["daily", "weekly"] })
    .notNull()
    .default("weekly"),
  lastSentAt: timestamp("last_sent_at", { withTimezone: true })
});

export const pushSubscription = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true })
  },
  (t) => [
    uniqueIndex("push_subscriptions_endpoint_key").on(t.endpoint),
    index("push_subscriptions_user_idx").on(t.userId)
  ]
);

/**
 * Токен отписки от писем. Живёт отдельно от сессии: ссылка в письме обязана
 * работать без входа на форум.
 */
export const unsubscribeToken = pgTable(
  "unsubscribe_tokens",
  {
    token: text("token").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [index("unsubscribe_tokens_user_idx").on(t.userId)]
);

export const notificationRelations = relations(notification, ({ one }) => ({
  user: one(user, { fields: [notification.userId], references: [user.id] }),
  actor: one(user, {
    fields: [notification.actorId],
    references: [user.id],
    relationName: "notification_actor"
  }),
  topic: one(topic, { fields: [notification.topicId], references: [topic.id] }),
  post: one(post, { fields: [notification.postId], references: [post.id] })
}));

export const pushSubscriptionRelations = relations(pushSubscription, ({ one }) => ({
  user: one(user, { fields: [pushSubscription.userId], references: [user.id] })
}));
