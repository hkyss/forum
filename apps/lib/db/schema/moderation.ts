import { relations } from "drizzle-orm";
import { boolean, index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { reportReasonEnum, reportStateEnum, reportTargetEnum, sanctionEnum } from "./enums";

/** Сигнал участника о нарушении. Попадает в очередь разбора. */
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
 * Аудит-запись: неизменяемый след действия модератора или админа. Пишется всегда,
 * даже когда действие сделал админ над самим собой.
 */
export const moderationAction = pgTable(
  "moderation_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
    /** Машинное имя действия: topic.lock, post.hide, user.ban, category.update. */
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    reason: text("reason"),
    /** Снимок того, что изменилось: до и после. */
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    index("moderation_actions_created_idx").on(t.createdAt),
    index("moderation_actions_actor_idx").on(t.actorId, t.createdAt),
    index("moderation_actions_target_idx").on(t.targetType, t.targetId)
  ]
);

/** Предупреждение, мут или бан. Активной считается непросроченная и неотозванная. */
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
    /** Пусто — бессрочно. Для предупреждения не имеет смысла. */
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

/** Стоп-слово или шаблон. Либо помечает пост на разбор, либо не даёт его опубликовать. */
export const bannedWord = pgTable(
  "banned_words",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pattern: text("pattern").notNull(),
    /** true — регулярное выражение, false — подстрока без учёта регистра. */
    isRegex: boolean("is_regex").notNull().default(false),
    /** block — отклонить публикацию, flag — опубликовать и отправить на разбор. */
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
