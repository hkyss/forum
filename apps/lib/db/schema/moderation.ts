import { relations } from "drizzle-orm";
import { boolean, index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { reportReasonEnum, reportStateEnum, reportTargetEnum, sanctionEnum } from "./enums";

/** A member's signal about a violation. It lands in the review queue. */
export const report = pgTable(
  "reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reporterId: text("reporter_id").references(() => user.id, { onDelete: "set null" }),
    targetType: reportTargetEnum("target_type").notNull(),
    targetId: text("target_id").notNull(),
    reason: reportReasonEnum("reason").notNull(),
    details: text("details"),
    state: reportStateEnum("state").notNull().default("open"),
    resolvedById: text("resolved_by_id").references(() => user.id, { onDelete: "set null" }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolutionNote: text("resolution_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    index("reports_queue_idx").on(t.state, t.createdAt),
    index("reports_target_idx").on(t.targetType, t.targetId),
    index("reports_reporter_idx").on(t.reporterId)
  ]
);

/**
 * An audit entry: the immutable trace of a moderator or admin action. Always written, even
 * when an admin did it to themselves.
 */
export const moderationAction = pgTable(
  "moderation_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
    /** The machine name of the action: topic.lock, post.hide, user.ban, category.update. */
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    reason: text("reason"),
    /** A snapshot of what changed: before and after. */
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    index("moderation_actions_created_idx").on(t.createdAt),
    index("moderation_actions_actor_idx").on(t.actorId, t.createdAt),
    index("moderation_actions_target_idx").on(t.targetType, t.targetId)
  ]
);

/** A warning, a mute or a ban. One counts as active while it is neither expired nor lifted. */
export const sanction = pgTable(
  "sanctions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: sanctionEnum("kind").notNull(),
    reason: text("reason").notNull(),
    issuedById: text("issued_by_id").references(() => user.id, { onDelete: "set null" }),
    /** Empty means indefinite. Meaningless for a warning. */
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedById: text("revoked_by_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    index("sanctions_user_idx").on(t.userId, t.kind, t.expiresAt),
    index("sanctions_created_idx").on(t.createdAt)
  ]
);

/** A stop word or pattern. It either flags a post for review or refuses to publish it. */
export const bannedWord = pgTable(
  "banned_words",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pattern: text("pattern").notNull(),
    /** true is a regular expression, false a case-insensitive substring. */
    isRegex: boolean("is_regex").notNull().default(false),
    /** block refuses the post, flag publishes it and sends it for review. */
    action: text("action", { enum: ["block", "flag"] })
      .notNull()
      .default("flag"),
    createdById: text("created_by_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [index("banned_words_action_idx").on(t.action)]
);

export const reportRelations = relations(report, ({ one }) => ({
  reporter: one(user, { fields: [report.reporterId], references: [user.id] }),
  resolvedBy: one(user, {
    fields: [report.resolvedById],
    references: [user.id],
    relationName: "report_resolver"
  })
}));

export const moderationActionRelations = relations(moderationAction, ({ one }) => ({
  actor: one(user, { fields: [moderationAction.actorId], references: [user.id] })
}));

export const sanctionRelations = relations(sanction, ({ one }) => ({
  user: one(user, { fields: [sanction.userId], references: [user.id] }),
  issuedBy: one(user, {
    fields: [sanction.issuedById],
    references: [user.id],
    relationName: "sanction_issuer"
  })
}));
