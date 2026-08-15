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
import { EMAIL_KINDS, EMAIL_STATES, uploadKindEnum } from "./enums";

/**
 * Forum settings: name, registration mode, limits, privacy. One row per key, the value is
 * JSON. The shape of the values is set by lib/settings, not by the database.
 */
export const forumSetting = pgTable("forum_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedById: text("updated_by_id").references(() => user.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
});

/**
 * What the forum writes to a person, and what happened to it. A row appears for every letter
 * the forum decided to send — including the ones it then decided not to: a letter stopped by
 * the switch or by the allowlist is the very thing an admin comes here to see, and a table
 * that only held successes would answer "why did nothing arrive" with silence.
 *
 * The body is deliberately not kept. The log answers who was written to and about what; the
 * text of a private message is not the admin panel's business.
 */
export const emailLog = pgTable(
  "email_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** What the letter was for. Text rather than an enum: kinds arrive with the code. */
    kind: text("kind", { enum: EMAIL_KINDS }).notNull(),
    recipient: text("recipient").notNull(),
    subject: text("subject").notNull(),
    state: text("state", { enum: EMAIL_STATES }).notNull().default("queued"),
    /** Why it was stopped, or what the mail server said when it refused. */
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** When it stopped being queued — sent, blocked or failed. */
    settledAt: timestamp("settled_at", { withTimezone: true })
  },
  (t) => [
    index("email_log_created_idx").on(t.createdAt),
    index("email_log_state_idx").on(t.state, t.createdAt),
    index("email_log_recipient_idx").on(t.recipient)
  ]
);

/**
 * An uploaded file. The key in storage does not depend on whether it is disk or S3 —
 * STORAGE_DRIVER picks the implementation.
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

/** An invite. It works when the registration mode is by invite. */
export const invite = pgTable(
  "invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull(),
    createdById: text("created_by_id").references(() => user.id, { onDelete: "set null" }),
    /** If set, only this address may accept the code. */
    email: text("email"),
    usesLeft: integer("uses_left").notNull().default(1),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    /**
     * A revoked invite stays as a row: people may already have arrived through it, and who
     * brought whom outlives the revocation. So a revocation is a timestamp, not a deletion and
     * not a zeroed remainder.
     */
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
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
 * A membership request, for when the registration mode is by approval. The member already
 * exists but cannot write until approved.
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

/** An action counter over a sliding window. Anti-spam and form protection lean on it. */
export const actionRate = pgTable(
  "action_rates",
  {
    /** A composite key like "post:create:<userId>" or "signup:<ip>". */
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
