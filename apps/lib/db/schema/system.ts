import { relations } from "drizzle-orm";
import {
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { post } from "./forum";
import { uploadKindEnum } from "./enums";

/**
 * Настройки форума: название, режим регистрации, лимиты, приватность. Одна строка
 * на ключ, значение — JSON. Схему значений задаёт lib/settings, а не БД.
 */
export const forumSetting = pgTable("forum_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedById: text("updated_by_id").references(() => user.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
});

/**
 * Загруженный файл. Ключ в хранилище не зависит от того, диск это или S3 —
 * реализацию выбирает STORAGE_DRIVER.
 */
export const upload = pgTable(
  "uploads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    uploaderId: text("uploader_id").references(() => user.id, { onDelete: "set null" }),
    kind: uploadKindEnum("kind").notNull().default("attachment"),
    storageKey: text("storage_key").notNull(),
    originalName: text("original_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    width: integer("width"),
    height: integer("height"),
    checksum: text("checksum"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    uniqueIndex("uploads_storage_key_key").on(t.storageKey),
    index("uploads_uploader_idx").on(t.uploaderId, t.createdAt),
    index("uploads_checksum_idx").on(t.checksum)
  ]
);

export const postAttachment = pgTable(
  "post_attachments",
  {
    postId: uuid("post_id")
      .notNull()
      .references(() => post.id, { onDelete: "cascade" }),
    uploadId: uuid("upload_id")
      .notNull()
      .references(() => upload.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0)
  },
  (t) => [
    primaryKey({ columns: [t.postId, t.uploadId] }),
    index("post_attachments_upload_idx").on(t.uploadId)
  ]
);

/** Приглашение. Работает, когда режим регистрации — по приглашениям. */
export const invite = pgTable(
  "invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull(),
    createdById: text("created_by_id").references(() => user.id, { onDelete: "set null" }),
    /** Если задан — код принимает только этот адрес. */
    email: text("email"),
    usesLeft: integer("uses_left").notNull().default(1),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    uniqueIndex("invites_code_key").on(t.code),
    index("invites_creator_idx").on(t.createdById)
  ]
);

export const inviteRedemption = pgTable(
  "invite_redemptions",
  {
    inviteId: uuid("invite_id")
      .notNull()
      .references(() => invite.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    redeemedAt: timestamp("redeemed_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [primaryKey({ columns: [t.inviteId, t.userId] })]
);

/**
 * Заявка на вступление, когда режим регистрации — с одобрением. Участник уже
 * создан, но до одобрения не может писать.
 */
export const membershipRequest = pgTable(
  "membership_requests",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    note: text("note"),
    state: text("state", { enum: ["pending", "approved", "rejected"] })
      .notNull()
      .default("pending"),
    decidedById: text("decided_by_id").references(() => user.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [index("membership_requests_state_idx").on(t.state, t.createdAt)]
);

/** Счётчик действий в скользящем окне. Антиспам и защита форм опираются на него. */
export const actionRate = pgTable(
  "action_rates",
  {
    /** Составной ключ вида "post:create:<userId>" либо "signup:<ip>". */
    key: text("key").primaryKey(),
    count: integer("count").notNull().default(0),
    windowStartedAt: timestamp("window_started_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [index("action_rates_window_idx").on(t.windowStartedAt)]
);

export const uploadRelations = relations(upload, ({ one, many }) => ({
  uploader: one(user, { fields: [upload.uploaderId], references: [user.id] }),
  attachments: many(postAttachment)
}));

export const postAttachmentRelations = relations(postAttachment, ({ one }) => ({
  post: one(post, { fields: [postAttachment.postId], references: [post.id] }),
  upload: one(upload, { fields: [postAttachment.uploadId], references: [upload.id] })
}));

export const inviteRelations = relations(invite, ({ one, many }) => ({
  createdBy: one(user, { fields: [invite.createdById], references: [user.id] }),
  redemptions: many(inviteRedemption)
}));
